import AcademicRecord from '../models/AcademicRecord.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';
import {
  ADVISING_SCHEDULE_STATUS,
  CREDIT_HOUR_LIMITS,
  MANDATORY_REMOVAL_STATUS,
  ROLES,
} from '../config/constants.js';
import { findOpenAdvisingTerm, findTermById } from './termLookup.js';
import { isAdvisingOpen } from './preference.service.js';
import { buildMandatoryCandidates } from './academicHistory.service.js';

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
// Allowed credit hours.
// TODO(REQ-059): the one calculation is allowedCreditHours(student) in creditRules.service.js (Abdulrahman Mohamed).
// It is not merged yet, so this is the same rule written from CREDIT_HOUR_LIMITS. When REQ-059 is merged, delete this
// function and import his: `import { allowedCreditHours } from './creditRules.service.js';`
// ---------------------------------------------------------------------------------------------------------------
export function allowedCreditHours(student) {
  const { allowanceBySemester, maximumHours, probation } = CREDIT_HOUR_LIMITS;
  const semester = student.currentSemester ?? 0;
  const band = allowanceBySemester.find(
    (row) => semester >= row.fromSemester && (row.toSemester === null || semester <= row.toSemester),
  );
  // Semesters below 3 are not in the workbook table (open question for the PM): the maximum is used until it is decided.
  const normal = band ? band.hours : maximumHours;
  const onProbation =
    (student.advisingReasons ?? []).some((reason) => String(reason).toLowerCase() === 'probation') ||
    (typeof student.gpa === 'number' && student.gpa >= probation.gpaThreshold);
  // 25% fewer hours, any decimal rounded up
  return onProbation ? Math.ceil((normal * (100 - probation.reductionPercent)) / 100) : normal;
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
async function scheduleContext(viewer, studentId, termId) {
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

function present(student, term, schedule, { candidates, removed }) {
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
    // only an open draft can change which courses are mandatory
    isEditable: schedule.status === ADVISING_SCHEDULE_STATUS.DRAFT && isAdvisingOpen(term),
    allowedHours: allowedCreditHours(student),
    maximumHours: CREDIT_HOUR_LIMITS.maximumHours,
    mandatoryHours: rows.filter((r) => r.selected).reduce((sum, r) => sum + (r.creditHours ?? 0), 0),
    candidates: rows,
    removedCourses: removed.map((course) => ({
      courseCode: course.courseCode,
      courseName: course.courseName,
      creditHours: course.creditHours,
    })),
  };
}

// GET: the mandatory candidates with the ones already chosen, the allowance and the removal requests.
export async function getAdvisingCourses(viewer, studentId, { termId } = {}) {
  const { student, term, schedule } = await scheduleContext(viewer, studentId, termId);
  return present(student, term, schedule, await mandatoryCandidatesFor(student, term));
}

// PUT (REQ-063): choose which mandatory candidates the schedule includes. Replaces the earlier choice.
// Mandatory courses are chosen before the others and use up the allowed hours first; choosing more than the allowance
// is possible but needs approved extra hours (REQ-083), so it is only shown as a warning in the editor.
export async function saveMandatoryCourses(viewer, studentId, { termId, courseCodes = [] } = {}) {
  const { student, term, schedule } = await scheduleContext(viewer, studentId, termId);
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.DRAFT) {
    throw ApiError.conflict('Only a draft can be edited. Reopen the schedule first');
  }
  if (!isAdvisingOpen(term)) {
    throw ApiError.forbidden(`The advising deadline for ${termLabel(term)} has passed`);
  }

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
    { returnDocument: 'after', timestamps: false },
  ).lean();
  if (!saved) {
    throw ApiError.conflict('This draft was changed by someone else. Reload it and try again');
  }
  return present(student, term, saved, found);
}
