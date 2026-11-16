import AcademicRecord from '../models/AcademicRecord.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';
import {
  ADVISING_SCHEDULE_STATUS,
  CREDIT_HOUR_LIMITS,
  EXTRA_HOURS_DECISION,
  MANDATORY_REMOVAL_STATUS,
  SETTLEMENT_STATUS,
  ROLES,
} from '../config/constants.js';
import { allowedCreditHours } from './creditRules.service.js';
import { findOpenAdvisingTerm, findTermById } from './termLookup.js';
import { assertDraftEditable, canEditDraft } from './draftAccess.js';
import { buildMandatoryCandidates } from './academicHistory.service.js';
import { bachelorTermOf, bachelorTermView } from './bachelorTerm.js';

// REQ-063: choose the mandatory courses of an advising student's schedule.
// REQ-073: the credit hours the advisor can see while building it (the allowance comes from here, the rest is
// calculated live in the editor from what is picked).
// Mandatory courses are the failed and unattended ones (REQ-061), except those with an approved removal (REQ-069).

const idOf = (value) => String(value?._id ?? value ?? '');
const termLabel = (term) => `${term.season} ${term.academicYear}`;

// The advising student with this student ID, if this Advisor or Coordinator may work on their schedule.
// Advisors only for the students assigned to them; Coordinators for anyone (same rule as the draft editor).
export async function advisingStudentFor(viewer, studentId) {
  const student = await Student.findOne({ studentId })
    .populate('user', 'fullName email role')
    .populate('advisor', 'fullName email')
    .lean();
  if (!student) throw ApiError.notFound(`No student found with ID ${studentId}`);
  if (student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.badRequest(`${studentId} is not an advising student`);
  }
  if (viewer.role === ROLES.ADVISOR && idOf(student.advisor) !== idOf(viewer._id)) {
    throw ApiError.forbidden('You can only work on schedules of advising students assigned to you');
  }
  return student;
}

// The requested term, otherwise the term currently being advised (null when no term is open).
export async function termFor(termId) {
  if (!termId) return findOpenAdvisingTerm();
  const term = await findTermById(termId);
  if (!term) throw ApiError.notFound('Academic term not found');
  return term;
}

// ---------------------------------------------------------------------------------------------------------------
// REQ-063: credit-hour limit of the schedule. The allowance is allowedCreditHours() of REQ-059 (null when the
// student's semester has none). Hours above it need approved extra hours (REQ-083 to 087).
// ---------------------------------------------------------------------------------------------------------------

// The hours of the courses in the schedule, each course counted once however many slots it has.
export function scheduleHours(schedule, { offeringsById, coursesById }) {
  const hoursByCourse = new Map();
  for (const entry of schedule.entries ?? []) {
    const offering = offeringsById.get(idOf(entry.offering));
    const course = coursesById.get(idOf(offering?.course));
    const key = codeKey(course?.code ?? entry.courseCode);
    if (!hoursByCourse.has(key)) hoursByCourse.set(key, course?.creditHours ?? 0);
  }
  return [...hoursByCourse.values()].reduce((sum, hours) => sum + hours, 0);
}

// ---------------------------------------------------------------------------------------------------------------
// REQ-061/063: failed and unattended courses are mandatory unless an approved removal applies, and they are chosen
// before the other courses. Only a course with a published offering in the term can be required: one that is not
// offered cannot be taken.
// ---------------------------------------------------------------------------------------------------------------

// The codes (as keys) of the courses with a published offering in the term.
function offeredKeys(term, { offeringsById, coursesById }) {
  const keys = new Set();
  for (const offering of offeringsById.values()) {
    if (!offering.isPublished || idOf(offering.term) !== idOf(term)) continue;
    const code = coursesById.get(idOf(offering.course))?.code;
    if (code) keys.add(codeKey(code));
  }
  return keys;
}

// The mandatory courses that can be taken this term but are not chosen yet: [{ courseCode, ... }].
export function missingMandatoryCourses(schedule, term, { offeringsById, coursesById, mandatory = [] }) {
  const offered = offeredKeys(term, { offeringsById, coursesById });
  const chosen = new Set((schedule.mandatoryCourses ?? []).map(codeKey));
  return mandatory.filter((c) => offered.has(codeKey(c.courseCode)) && !chosen.has(codeKey(c.courseCode)));
}

// REQ-079: the mandatory courses with no published offering in the term. They cannot be taken now, so they do not block
// the schedule, but the advisor is told about them (a note in the validation list, not an issue).
export function notOfferedMandatoryCourses(term, { offeringsById, coursesById, mandatory = [] }) {
  const offered = offeredKeys(term, { offeringsById, coursesById });
  return mandatory.filter((c) => !offered.has(codeKey(c.courseCode)));
}

// The issues that stop marking the draft ready: a mandatory course left out, or chosen without slots.
export function mandatoryCourseIssues(schedule, term, catalogue) {
  const issues = missingMandatoryCourses(schedule, term, catalogue).map((c) => ({
    code: 'MANDATORY_LEFT_OUT',
    message: `${c.courseCode} is mandatory: include it in the schedule or request its removal`,
  }));
  const offered = offeredKeys(term, catalogue);
  const picked = new Set((schedule.entries ?? []).map((e) => codeKey(e.courseCode)));
  for (const code of schedule.mandatoryCourses ?? []) {
    if (offered.has(codeKey(code)) && !picked.has(codeKey(code))) {
      issues.push({ code: 'MANDATORY_NO_SLOTS', message: `${code} is a mandatory course: pick its slots` });
    }
  }
  return issues;
}

// The draft save is refused when it adds a course that is not mandatory while a mandatory course is not chosen yet.
// Courses already in the draft are left alone, so removing courses is always possible.
export function mandatoryFirstProblem(schedule, term, entries, catalogue) {
  const missing = missingMandatoryCourses(schedule, term, catalogue);
  if (!missing.length) return null;
  const mandatoryKeys = new Set((catalogue.mandatory ?? []).map((c) => codeKey(c.courseCode)));
  const before = new Set((schedule.entries ?? []).map((e) => codeKey(e.courseCode)));
  const other = entries.find(
    (e) => !mandatoryKeys.has(codeKey(e.courseCode)) && !before.has(codeKey(e.courseCode)),
  );
  if (!other) return null;
  const codes = missing.map((c) => c.courseCode).join(', ');
  return `Choose the mandatory courses before adding ${other.courseCode}: ${codes}. Include them or request their removal`;
}

// The extra hours the Coordinator approved for the student in the term (REQ-083 to 087). One place for the rule, so the
// processing check below and adding a course (REQ-071) agree. REQ-102: a refunded or cancelled request no longer gives
// its hours.
export async function approvedExtraHours(studentId, termId) {
  const approved = await ExtraHoursRequest.find(
    {
      student: studentId,
      term: termId,
      status: EXTRA_HOURS_DECISION.APPROVED,
      'settlement.status': { $nin: [SETTLEMENT_STATUS.REFUNDED, SETTLEMENT_STATUS.CANCELLED] },
    },
    'totalHours',
  ).lean();
  return approved.reduce((sum, request) => sum + (request.totalHours ?? 0), 0);
}

// The blocking issue when the schedule has more hours than the allowance plus the approved extra hours: [{ code, message }].
// The advising schedule service runs it before processing (REQ-081), next to the extra-hours blockers.
export async function creditHourBlockers(student, schedule, catalogue) {
  const allowed = allowedCreditHours(student);
  if (allowed === null) return []; // no allowance for this semester yet (REQ-059)
  const selected = scheduleHours(schedule, catalogue);
  if (selected <= allowed) return [];

  const approvedHours = await approvedExtraHours(schedule.student, schedule.term);
  if (selected <= allowed + approvedHours) return [];

  const over = selected - allowed - approvedHours;
  return [
    {
      code: 'CREDIT_HOURS_OVER',
      message: `The schedule has ${selected} hours but ${allowed + approvedHours} are allowed${
        approvedHours ? ` (including ${approvedHours} approved extra hours)` : ''
      }. Remove ${over} ${over === 1 ? 'hour' : 'hours'} or request extra hours.`,
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Mandatory candidates
// ---------------------------------------------------------------------------------------------------------------

const removalView = (request) =>
  request
    ? {
        id: idOf(request),
        status: request.status,
        reason: request.reason,
        note: request.note,
        decisionNote: request.decisionNote ?? null,
      }
    : null;

// The student's mandatory candidates for the term, and the ones taken out by an approved removal.
// A candidate carries its latest removal request (pending or rejected) so the page can show where it stands.
export async function mandatoryCandidatesFor(student, term) {
  const [records, requests] = await Promise.all([
    AcademicRecord.find({ student: student._id }).populate('course', 'code name').lean(),
    MandatoryRemovalRequest.find({ student: student._id, term: term._id })
      .sort({ createdAt: 1 })
      .lean(),
  ]);
  const { courses } = buildMandatoryCandidates(student, records);

  const latest = new Map(); // oldest first, so the newest request of a course wins
  for (const request of requests) latest.set(codeKey(request.courseCode), request);

  const candidates = [];
  const removed = [];
  for (const course of courses) {
    const request = latest.get(codeKey(course.courseCode));
    if (request?.status === MANDATORY_REMOVAL_STATUS.APPROVED) removed.push(course);
    else candidates.push({ ...course, removalRequest: removalView(request) });
  }
  return { candidates, removed };
}

// The student's schedule for the term. Same choice as the draft editor: the requested term, otherwise the term
// being advised, otherwise (for example after the deadline) the student's latest schedule.
export async function scheduleContext(viewer, studentId, termId) {
  const student = await advisingStudentFor(viewer, studentId);
  let term = await termFor(termId);
  let schedule = term
    ? await AdvisingSchedule.findOne({ student: student._id, term: term._id }).lean()
    : null;
  if (!schedule && !termId) {
    const latest = await AdvisingSchedule.findOne({ student: student._id })
      .sort({ createdAt: -1 })
      .lean();
    if (latest) {
      term = await findTermById(latest.term);
      schedule = latest;
    }
  }
  if (!term) throw ApiError.notFound('No academic term is open for advising');
  if (!schedule) {
    throw ApiError.notFound(
      `${studentId} has no schedule for ${termLabel(term)}. Create a draft first`,
    );
  }
  return { student, term, schedule };
}

function present(student, term, schedule, { candidates, removed }, bachelor = null, viewer = null) {
  const selected = new Set((schedule.mandatoryCourses ?? []).map(codeKey));
  const rows = candidates.map((course) => ({
    courseCode: course.courseCode,
    courseName: course.courseName,
    creditHours: course.creditHours,
    reason: course.reason,
    selected: selected.has(codeKey(course.courseCode)),
    removalRequest: course.removalRequest,
  }));
  return {
    student: {
      studentId: student.studentId,
      fullName: student.user?.fullName ?? '',
      currentSemester: student.currentSemester,
    },
    term: {
      id: idOf(term),
      academicYear: term.academicYear,
      season: term.season,
      advisingDeadline: term.advisingDeadline,
    },
    status: schedule.status,
    // only an open draft can change which courses are mandatory (a reopened one too, for the Coordinator, REQ-082)
    isEditable: canEditDraft(term, schedule, viewer),
    allowedHours: allowedCreditHours(student),
    maximumHours: CREDIT_HOUR_LIMITS.maximumHours,
    mandatoryHours: rows.filter((r) => r.selected).reduce((sum, r) => sum + (r.creditHours ?? 0), 0),
    candidates: rows,
    removedCourses: removed.map((course) => ({
      courseCode: course.courseCode,
      courseName: course.courseName,
      creditHours: course.creditHours,
    })),
    // REQ-060: in the bachelor term the project uses `projectHours` and every other course is an extra hour
    // (docs/schema.md, "Bachelor term"); null in a normal term
    bachelorProject: bachelorTermView(bachelor),
  };
}

// GET: the mandatory candidates with the ones already chosen, the allowance and the removal requests.
export async function getAdvisingCourses(viewer, studentId, { termId } = {}) {
  const { student, term, schedule } = await scheduleContext(viewer, studentId, termId);
  const [found, bachelor] = await Promise.all([
    mandatoryCandidatesFor(student, term),
    bachelorTermOf(student._id, term),
  ]);
  return present(student, term, schedule, found, bachelor, viewer);
}

// PUT (REQ-063): choose which mandatory candidates the schedule includes. Replaces the earlier choice.
// Mandatory courses are chosen before the others and use up the allowed hours first; choosing more than the allowance
// is possible but needs approved extra hours (REQ-083), so it is only shown as a warning in the editor.
export async function saveMandatoryCourses(viewer, studentId, { termId, courseCodes = [] } = {}) {
  const { student, term, schedule } = await scheduleContext(viewer, studentId, termId);
  // before the advising deadline, or a reopened draft for the Coordinator after it (REQ-082, draftAccess.js)
  assertDraftEditable(term, schedule, viewer);

  const found = await mandatoryCandidatesFor(student, term);
  const byKey = new Map(found.candidates.map((c) => [codeKey(c.courseCode), c]));
  const removedKeys = new Set(found.removed.map((c) => codeKey(c.courseCode)));

  const problems = [];
  const chosen = [];
  const seen = new Set();
  courseCodes.forEach((code, i) => {
    const key = codeKey(code);
    if (seen.has(key)) return; // the same course twice is the same choice
    seen.add(key);
    const candidate = byKey.get(key);
    if (!candidate) {
      problems.push({
        path: `courseCodes.${i}`,
        message: removedKeys.has(key)
          ? `${code} was removed from the mandatory courses of this student`
          : `${code} is not a mandatory course for this student`,
      });
      return;
    }
    chosen.push(candidate.courseCode); // always the stored spelling of the code
  });
  if (problems.length) throw ApiError.badRequest(problems[0].message, problems);

  // One atomic update: the chosen codes and the isMandatory flag of the entries already in the draft.
  // timestamps are left alone on purpose: the editor's `version` belongs to the picked slots (REQ-074), and choosing the
  // mandatory courses must not make an unsaved slot selection in the editor look outdated.
  const lowered = chosen.map(codeKey);
  const saved = await AdvisingSchedule.findOneAndUpdate(
    { _id: schedule._id, status: ADVISING_SCHEDULE_STATUS.DRAFT },
    [
      {
        $set: {
          mandatoryCourses: { $literal: chosen },
          updatedBy: viewer._id,
          entries: {
            $map: {
              input: '$entries',
              as: 'entry',
              in: {
                $mergeObjects: [
                  '$$entry',
                  { isMandatory: { $in: [{ $toLower: '$$entry.courseCode' }, { $literal: lowered }] } },
                ],
              },
            },
          },
        },
      },
    ],
    // updatePipeline: Mongoose 9 refuses an update written as a pipeline (an array) unless it is asked for
    { returnDocument: 'after', timestamps: false, updatePipeline: true },
  ).lean();
  if (!saved) {
    throw ApiError.conflict('This draft was changed by someone else. Reload it and try again');
  }
  return present(student, term, saved, found, await bachelorTermOf(student._id, term), viewer);
}
