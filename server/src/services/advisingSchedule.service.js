import mongoose from 'mongoose';
import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import Preference from '../models/Preference.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import {
  ROLES,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  SETTLEMENT_STATUS,
  ADVISING_SCHEDULE_STATUS,
  ADVISING_WORKFLOW_STATUSES,
  BLOCKING_STEPS,
  SLOT_TYPE_VALUES,
} from '../config/constants.js';
import { findTermById, findOpenAdvisingTerm } from './termLookup.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import { isAdvisingOpen, PREFERENCES_DISCLAIMER } from './preference.service.js';
import { toSessions, buildWeeklyCalendar, summarizeCourses } from './schedule.service.js';
import { getCourseHours, sessionPlan } from './scheduleTemplateRules.js';

// REQ-062: an Advisor or Coordinator creates an open (empty) draft schedule for an advising student,
// while seeing the student's submitted scheduling preferences (REQ-057). Preferences are optional.
// Courses and slots are added later (REQ-063, 071, 076); saving and editing drafts is REQ-074.

const idOf = (value) => String(value?._id ?? value ?? '');

// The advising student with this student ID, if this Advisor or Coordinator may build their schedule.
// Advisors build schedules only for the advising students assigned to them; Coordinators for anyone.
async function advisingStudentFor(viewer, studentId) {
  const student = await Student.findOne({ studentId })
    .populate('user', 'fullName email role')
    .populate('advisor', 'fullName email')
    .lean();
  if (!student) throw ApiError.notFound(`No student found with ID ${studentId}`);
  if (student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.badRequest(`${studentId} is not an advising student`);
  }
  if (viewer.role === ROLES.ADVISOR && idOf(student.advisor) !== idOf(viewer._id)) {
    throw ApiError.forbidden('You can only build schedules for advising students assigned to you');
  }
  return student;
}

// The requested term, otherwise the term currently being advised (null when no term is open).
async function termFor(termId) {
  if (!termId) return findOpenAdvisingTerm();
  const term = await findTermById(termId);
  if (!term) throw ApiError.notFound('Academic term not found');
  return term;
}

const termLabel = (term) => `${term.season} ${term.academicYear}`;

const studentView = (student) => ({
  studentId: student.studentId,
  fullName: student.user?.fullName ?? '',
  email: student.user?.email ?? '',
  major: student.major ?? null,
  currentSemester: student.currentSemester,
  advisingReasons: student.advisingReasons ?? [],
  advisor: student.advisor?.fullName
    ? { fullName: student.advisor.fullName, email: student.advisor.email }
    : null,
});

const termView = (term) =>
  term
    ? {
        id: idOf(term),
        academicYear: term.academicYear,
        season: term.season,
        advisingDeadline: term.advisingDeadline,
      }
    : null;

function present(student, term, preference, schedule) {
  return {
    student: studentView(student),
    term: termView(term),
    isOpen: isAdvisingOpen(term),
    // REQ-062: the submitted preferences are shown while the draft is created (null if none)
    preferences: preference
      ? {
          items: preference.items ?? [],
          note: preference.note ?? '',
          submittedAt: preference.submittedAt ?? null,
          updatedAt: preference.updatedAt ?? null,
          revision: preference.revision ?? null,
        }
      : null,
    disclaimer: PREFERENCES_DISCLAIMER,
    schedule: schedule
      ? {
          id: idOf(schedule),
          status: schedule.status,
          entryCount: schedule.entries?.length ?? 0,
          createdAt: schedule.createdAt ?? null,
          updatedAt: schedule.updatedAt ?? null,
        }
      : null,
  };
}

async function preferenceAndSchedule(student, term) {
  if (!term) return [null, null];
  const filter = { student: student._id, term: term._id };
  return Promise.all([Preference.findOne(filter).lean(), AdvisingSchedule.findOne(filter).lean()]);
}

// The student's most recent advising schedule (any term) and its term; both null if there is none.
async function latestScheduleOf(student) {
  const schedule = await AdvisingSchedule.findOne({ student: student._id })
    .sort({ createdAt: -1 })
    .lean();
  if (!schedule) return { schedule: null, term: null };
  return { schedule, term: await findTermById(schedule.term) };
}

// GET: what the Advisor or Coordinator sees before creating the draft.
// After the advising deadline (no term open), it shows the student's latest schedule and its term,
// so a reviewed schedule can still be opened and processed.
export async function getDraftSetup(viewer, studentId, { termId } = {}) {
  const student = await advisingStudentFor(viewer, studentId);
  const term = await termFor(termId);
  if (!term && !termId) {
    const latest = await latestScheduleOf(student);
    if (latest.term) {
      const preference = await Preference.findOne({
        student: student._id,
        term: latest.term._id,
      }).lean();
      return present(student, latest.term, preference, latest.schedule);
    }
  }
  const [preference, schedule] = await preferenceAndSchedule(student, term);
  return present(student, term, preference, schedule);
}

// REQ-006: Student.workflowStatus and blockingStep are "set by services only", by the service that performs the
// workflow action. The advising-students list (REQ-050/052) and the profile (REQ-004) read them from the student.
// Blocking steps use the team's fixed values (BLOCKING_STEPS), which the students-list filter (REQ-008) matches.
const blockingStep = (text) => {
  if (!BLOCKING_STEPS.includes(text)) throw new Error(`Unknown blocking step: ${text}`);
  return text;
};
const WORKFLOW = {
  [ADVISING_SCHEDULE_STATUS.DRAFT]: {
    workflowStatus: ADVISING_WORKFLOW_STATUSES.DRAFT,
    blockingStep: blockingStep('Advisor to complete the draft'),
  },
  [ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW]: {
    workflowStatus: ADVISING_WORKFLOW_STATUSES.READY_FOR_STUDENT_REVIEW,
    blockingStep: blockingStep('Student review or slot-change request'),
  },
  [ADVISING_SCHEDULE_STATUS.PROCESSED]: {
    workflowStatus: ADVISING_WORKFLOW_STATUSES.PROCESSED,
    blockingStep: null, // nothing left to wait on
  },
};

// Records on the student where their advising workflow now stands (this also moves the student's updatedAt).
async function recordWorkflow(student, scheduleStatus) {
  const { workflowStatus, blockingStep } = WORKFLOW[scheduleStatus];
  await Student.updateOne(
    { _id: student._id },
    blockingStep
      ? { $set: { workflowStatus, blockingStep } }
      : { $set: { workflowStatus }, $unset: { blockingStep: '' } },
  );
}

// POST: create the open draft. Only before the term's advising deadline, and only once per term.
export async function createDraft(viewer, studentId, { termId } = {}) {
  const student = await advisingStudentFor(viewer, studentId);
  const term = await termFor(termId);
  if (!term) throw ApiError.notFound('No academic term is open for advising');
  if (!isAdvisingOpen(term)) {
    throw ApiError.forbidden(
      `The advising deadline for ${termLabel(term)} has passed. A draft can no longer be created`,
    );
  }

  const [preference, existing] = await preferenceAndSchedule(student, term);
  const alreadyExists = () =>
    ApiError.conflict(`${studentId} already has a schedule for ${termLabel(term)}`);
  if (existing) {
    // a schedule created only by an extra-credit request is still an empty draft: reuse it
    const createdByExtraCredit = (existing.extraCreditRequests?.length ?? 0) > 0;
    if (
      createdByExtraCredit &&
      existing.status === ADVISING_SCHEDULE_STATUS.DRAFT &&
      !existing.entries?.length
    ) {
      await recordWorkflow(student, ADVISING_SCHEDULE_STATUS.DRAFT);
      return present(student, term, preference, existing);
    }
    throw alreadyExists();
  }

  let schedule;
  try {
    schedule = await AdvisingSchedule.create({
      student: student._id,
      term: term._id,
      status: ADVISING_SCHEDULE_STATUS.DRAFT,
      entries: [],
      createdBy: viewer._id,
      updatedBy: viewer._id,
    });
  } catch (err) {
    if (err?.code === 11000) throw alreadyExists(); // created by someone else at the same moment
    throw err;
  }
  await recordWorkflow(student, ADVISING_SCHEDULE_STATUS.DRAFT);
  return present(student, term, preference, schedule.toObject?.() ?? schedule);
}

// ---------------------------------------------------------------------------
// REQ-074: save an incomplete draft and continue editing it later
// ---------------------------------------------------------------------------
// Saving keeps whatever has been picked so far, even if courses or slots are still missing.
// Seats are not taken here: capacity, clashes and completeness are checked when slots are assigned
// (REQ-076/077/078) and before processing (REQ-079). Only drafts can be edited.

const byId = (docs) => new Map(docs.map((d) => [idOf(d), d]));

// The student's schedule with its term; throws if there is none yet. Which one:
// the requested term's; otherwise the open advising term's, if the student has one;
// otherwise (e.g. after the advising deadline) the student's latest schedule.
async function draftFor(viewer, studentId, termId) {
  const student = await advisingStudentFor(viewer, studentId);
  if (termId) {
    const term = await termFor(termId);
    const schedule = await AdvisingSchedule.findOne({
      student: student._id,
      term: term._id,
    }).lean();
    if (!schedule) {
      throw ApiError.notFound(
        `${studentId} has no schedule for ${termLabel(term)}. Create a draft first`,
      );
    }
    return { student, term, schedule };
  }

  const open = await findOpenAdvisingTerm();
  if (open) {
    const schedule = await AdvisingSchedule.findOne({
      student: student._id,
      term: open._id,
    }).lean();
    if (schedule) return { student, term: open, schedule };
  }

  const latest = await latestScheduleOf(student);
  if (!latest.schedule) {
    throw ApiError.notFound(`${studentId} has no advising schedule yet. Create a draft first`);
  }
  if (!latest.term) throw ApiError.notFound('Academic term not found');
  return { student, term: latest.term, schedule: latest.schedule };
}

// The term's published offerings (what can be picked) plus any offering the draft already uses.
async function offeringsFor(term, entries = []) {
  const usedIds = entries.map((e) => e.offering);
  const offerings = await Offering.find({
    $or: [{ term: term._id, isPublished: true }, { _id: { $in: usedIds } }],
  }).lean();
  const courses = await Course.find({ _id: { $in: offerings.map((o) => o.course) } }).lean();
  return { offeringsById: byId(offerings), coursesById: byId(courses) };
}

const slotView = (slot) => ({
  id: idOf(slot),
  type: slot.type,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
  maxCapacity: slot.maxCapacity,
  remainingCapacity: slot.maxCapacity - (slot.assignedCount ?? 0),
});

function presentDraft(student, term, schedule, { offeringsById, coursesById }) {
  const sessions = toSessions(schedule, offeringsById, coursesById);
  const catalogue = [...offeringsById.values()]
    .filter((o) => o.isPublished && idOf(o.term) === idOf(term))
    .map((o) => {
      const course = coursesById.get(idOf(o.course)) ?? {};
      return {
        id: idOf(o),
        code: course.code ?? '',
        name: course.name ?? '',
        creditHours: course.creditHours ?? 0,
        instructors: o.instructors ?? [],
        slots: (o.slots ?? []).map(slotView),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  return {
    student: studentView(student),
    term: termView(term),
    isOpen: isAdvisingOpen(term),
    schedule: {
      id: idOf(schedule),
      status: schedule.status,
      isEditable: schedule.status === ADVISING_SCHEDULE_STATUS.DRAFT && isAdvisingOpen(term),
      entries: (schedule.entries ?? []).map((e) => ({
        offeringId: idOf(e.offering),
        slotId: idOf(e.slotId),
        week: e.week ?? null,
      })),
      // send this back when saving, so two people cannot overwrite each other's work
      version: schedule.updatedAt ? new Date(schedule.updatedAt).toISOString() : null,
      updatedAt: schedule.updatedAt ?? null,
      processedAt: schedule.processedAt ?? null, // REQ-081
    },
    ...buildWeeklyCalendar(sessions),
    registered: summarizeCourses(sessions),
    offerings: catalogue,
    // REQ-080/081: what still blocks marking the draft ready, or processing the reviewed schedule
    readiness: readinessOf(schedule, term, { offeringsById, coursesById }),
  };
}

// GET: the draft as saved so far, with the term's offerings to pick from.
export async function getDraft(viewer, studentId, { termId } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  return presentDraft(student, term, schedule, await offeringsFor(term, schedule.entries));
}

// Checks the picked slots against the term's published offerings and builds the entries to store.
// courseCode and slotType are taken from the database, never from the request.
function toEntries(picks, term, { offeringsById, coursesById }) {
  const problems = [];
  const seen = new Set();
  const entries = [];
  picks.forEach((pick, i) => {
    const path = `entries.${i}`;
    const offering = offeringsById.get(String(pick.offeringId));
    if (!offering || idOf(offering.term) !== idOf(term) || !offering.isPublished) {
      problems.push({ path, message: 'This course is not a published offering in this term' });
      return;
    }
    const slot = (offering.slots ?? []).find((s) => idOf(s) === String(pick.slotId));
    const code = coursesById.get(idOf(offering.course))?.code ?? '';
    if (!slot) {
      problems.push({ path, message: `This slot is not one of ${code}'s slots` });
      return;
    }
    if (seen.has(idOf(slot))) {
      problems.push({ path, message: `${code} ${slot.type} ${slot.groupNumber} is listed twice` });
      return;
    }
    seen.add(idOf(slot));
    entries.push({
      offering: offering._id,
      courseCode: code,
      slotType: slot.type,
      slotId: slot._id,
      week: pick.week ?? null,
    });
  });
  if (problems.length) throw ApiError.badRequest(problems[0].message, problems);
  return entries;
}

// PUT: save the draft as it is now (it may still be incomplete) and keep editing later.
export async function saveDraft(viewer, studentId, { termId, entries: picks = [], version } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.DRAFT) {
    throw ApiError.conflict('Only a draft can be edited. Reopen the schedule first');
  }
  if (!isAdvisingOpen(term)) {
    throw ApiError.forbidden(`The advising deadline for ${termLabel(term)} has passed`);
  }

  const catalogue = await offeringsFor(term, schedule.entries);
  const missing = picks.filter((p) => !catalogue.offeringsById.has(String(p.offeringId)));
  if (missing.length) {
    const extra = await Offering.find({ _id: { $in: missing.map((p) => p.offeringId) } }).lean();
    extra.forEach((o) => catalogue.offeringsById.set(idOf(o), o));
  }
  const entries = toEntries(picks, term, catalogue);

  // Atomic: only a draft that nobody else saved since this editor loaded it is overwritten.
  const filter = { _id: schedule._id, status: ADVISING_SCHEDULE_STATUS.DRAFT };
  if (version) filter.updatedAt = new Date(version);
  const saved = await AdvisingSchedule.findOneAndUpdate(
    filter,
    { $set: { entries, updatedBy: viewer._id } },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!saved) {
    throw ApiError.conflict(
      'This draft was changed by someone else since you opened it. Reload it and try again',
    );
  }
  await recordWorkflow(student, ADVISING_SCHEDULE_STATUS.DRAFT);
  return presentDraft(student, term, saved, catalogue);
}

// REQ-081: things outside the schedule itself that must be settled before it can be processed.
// Pending slot-change requests (REQ-040) and unresolved extra-hours approvals or payment choices
// (REQ-083 to REQ-092) are not built yet; their owners add their checks here, as { code, message }.
function processingBlockers() {
  return [];
}

// ---------------------------------------------------------------------------
// REQ-080: mark a complete and valid draft as Ready for Student Review
// ---------------------------------------------------------------------------
// The draft must have at least one course, exactly the lecture, tutorial and lab sessions each picked
// course needs (sessionPlan() of REQ-028: 2 hours = 1 weekly session, a leftover odd hour = 1 session
// every other week, in week A or B), only published offerings of the term, and no timetable clash.
// Seats (REQ-076), mandatory courses and credit-hour limits (REQ-063/073) and the full validation list
// (REQ-079) are checked by those REQs.

const TYPE_LABELS = { lecture: 'lecture', tutorial: 'tutorial', lab: 'lab' };
const KIND_LABELS = { weekly: 'weekly', alternating: 'every-other-week' };
const sessionsLabel = (n, kind, type) =>
  `${n} ${KIND_LABELS[kind]} ${TYPE_LABELS[type] ?? type}${n === 1 ? '' : 's'}`;

/**
 * The picks of one course compared with the sessions the course needs: [{ code, message }].
 * A pick in week A or B counts as an every-other-week session, any other pick as a weekly one.
 * A course without hour fields falls back to "at least one of each type its offering has".
 */
export function slotCountIssues(code, course, offering, picks) {
  const slotsById = new Map((offering.slots ?? []).map((s) => [idOf(s), s]));
  const typeOf = (pick) => slotsById.get(idOf(pick.slotId))?.type;
  const plan = sessionPlan(getCourseHours(course));
  const issues = [];

  if (!plan) {
    const picked = new Set(picks.map(typeOf).filter(Boolean));
    const required = [...new Set((offering.slots ?? []).map((s) => s.type))];
    for (const type of required.filter((t) => !picked.has(t))) {
      issues.push({
        code: 'MISSING_SLOT',
        message: `${code} has no ${TYPE_LABELS[type] ?? type} assigned`,
      });
    }
    return issues;
  }

  for (const type of SLOT_TYPE_VALUES) {
    const ofType = picks.filter((p) => typeOf(p) === type);
    const assigned = {
      weekly: ofType.filter((p) => !p.week).length,
      alternating: ofType.filter((p) => p.week).length,
    };
    for (const kind of ['weekly', 'alternating']) {
      const need = plan[type][kind];
      const n = assigned[kind];
      if (n > need) {
        issues.push({
          code: 'TOO_MANY_SLOTS',
          message: `${code}: ${sessionsLabel(n, kind, type)} assigned but ${need} needed`,
        });
      } else if (n < need) {
        issues.push({
          code: 'MISSING_SLOT',
          message: `${code}: ${sessionsLabel(need - n, kind, type)} still needed`,
        });
      }
    }
  }
  return issues;
}

/** The blocking issues of a draft: [{ code, message }]. An empty list means it can be marked ready. */
export function validateDraft(schedule, term, { offeringsById, coursesById }) {
  const issues = [];
  const entries = schedule.entries ?? [];
  if (!entries.length) {
    return [
      { code: 'EMPTY', message: 'Add at least one course before marking the schedule ready' },
    ];
  }

  const byOffering = new Map();
  for (const e of entries) {
    const key = idOf(e.offering);
    if (!byOffering.has(key)) byOffering.set(key, []);
    byOffering.get(key).push(e);
  }
  for (const [offeringId, picks] of byOffering) {
    const offering = offeringsById.get(offeringId);
    const code = coursesById.get(idOf(offering?.course))?.code ?? picks[0].courseCode;
    if (!offering || idOf(offering.term) !== idOf(term) || !offering.isPublished) {
      issues.push({
        code: 'UNPUBLISHED',
        message: `${code} is not a published offering in this term`,
      });
      continue;
    }
    issues.push(...slotCountIssues(code, coursesById.get(idOf(offering.course)), offering, picks));
  }

  const { days } = buildWeeklyCalendar(toSessions(schedule, offeringsById, coursesById));
  for (const day of days) {
    const clashing = day.sessions.filter((s) => s.hasClash);
    if (clashing.length) {
      const names = clashing.map((s) => `${s.courseCode} ${s.type} ${s.startTime}`).join(', ');
      issues.push({ code: 'CLASH', message: `Clash on ${day.day}: ${names}` });
    }
  }
  return issues;
}

function readinessOf(schedule, term, catalogue) {
  const issues = [...validateDraft(schedule, term, catalogue), ...processingBlockers(schedule)];
  const canMark =
    schedule.status === ADVISING_SCHEDULE_STATUS.DRAFT && isAdvisingOpen(term) && !issues.length;
  const canProcess =
    schedule.status === ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW && !issues.length;
  return { canMarkReady: canMark, canProcess, issues };
}

// POST: mark the saved draft Ready for Student Review. The student can then see it (read-only).
export async function markReadyForReview(viewer, studentId, { termId, version } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.DRAFT) {
    throw ApiError.conflict('Only a draft can be marked ready for review');
  }
  if (!isAdvisingOpen(term)) {
    throw ApiError.forbidden(`The advising deadline for ${termLabel(term)} has passed`);
  }
  const catalogue = await offeringsFor(term, schedule.entries);
  const issues = validateDraft(schedule, term, catalogue);
  if (issues.length) {
    throw ApiError.badRequest(
      'The schedule is not complete yet',
      issues.map((i) => ({ path: i.code, message: i.message })),
    );
  }

  // Atomic: only the draft exactly as validated here (and as the editor loaded it) changes status.
  const filter = {
    _id: schedule._id,
    status: ADVISING_SCHEDULE_STATUS.DRAFT,
    updatedAt: schedule.updatedAt,
  };
  if (version && new Date(version).getTime() !== new Date(schedule.updatedAt).getTime()) {
    throw ApiError.conflict('This draft was changed since you opened it. Reload it and try again');
  }
  const saved = await AdvisingSchedule.findOneAndUpdate(
    filter,
    { $set: { status: ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW, updatedBy: viewer._id } },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!saved) {
    throw ApiError.conflict('This draft was changed since you opened it. Reload it and try again');
  }
  await recordWorkflow(student, ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW);
  return presentDraft(student, term, saved, catalogue);
}

// ---------------------------------------------------------------------------
// REQ-081: process a valid advising schedule (make it final)
// ---------------------------------------------------------------------------
// Only a schedule that is Ready for Student Review can be processed. It is checked again, then becomes
// `processed`: final, read-only, and the student can download and print it (REQ-049).

export async function processSchedule(viewer, studentId, { termId, version } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW) {
    throw ApiError.conflict(
      schedule.status === ADVISING_SCHEDULE_STATUS.PROCESSED
        ? 'This schedule is already processed'
        : 'Mark the schedule ready for student review before processing it',
    );
  }
  const catalogue = await offeringsFor(term, schedule.entries);
  const issues = [...validateDraft(schedule, term, catalogue), ...processingBlockers(schedule)];
  if (issues.length) {
    throw ApiError.badRequest(
      'The schedule cannot be processed yet',
      issues.map((i) => ({ path: i.code, message: i.message })),
    );
  }
  if (version && new Date(version).getTime() !== new Date(schedule.updatedAt).getTime()) {
    throw ApiError.conflict(
      'This schedule was changed since you opened it. Reload it and try again',
    );
  }

  // Atomic: only the reviewed schedule exactly as checked here becomes final, and only once.
  const now = new Date();
  const saved = await AdvisingSchedule.findOneAndUpdate(
    {
      _id: schedule._id,
      status: ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
      updatedAt: schedule.updatedAt,
    },
    {
      $set: {
        status: ADVISING_SCHEDULE_STATUS.PROCESSED,
        processedBy: viewer._id,
        processedAt: now,
        updatedBy: viewer._id,
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!saved) {
    throw ApiError.conflict(
      'This schedule was changed since you opened it. Reload it and try again',
    );
  }
  await recordWorkflow(student, ADVISING_SCHEDULE_STATUS.PROCESSED);
  return presentDraft(student, term, saved, catalogue);
}

// REQ-083: request extra credit hours for an advising student with cumulative history validation
export async function requestExtraCredit(viewer, studentId, body) {
  const { termId, courses, requestedHours } = body;
  const student = await advisingStudentFor(viewer, studentId);

  const term = termId
    ? (await findTermById(termId).catch(() => null)) || (await findOpenAdvisingTerm())
    : await findOpenAdvisingTerm();
  if (!term) throw ApiError.notFound('Academic term not found');

  const standing = String(student.academicStanding || student.academicStatus || '').toLowerCase();
  if (standing.includes('probation')) {
    throw ApiError.badRequest('Probation students cannot request extra credit hours.');
  }

  const requestedNum = Number(requestedHours);
  if (!Number.isFinite(requestedNum) || requestedNum <= 0) {
    throw ApiError.badRequest('Requested hours must be greater than zero.');
  }
  if (!Array.isArray(courses) || !courses.length) {
    throw ApiError.badRequest('At least one course is required.');
  }

  // every course must exist, and the course hours must add up to the requested hours
  const courseDocs = await Course.find({ _id: { $in: courses.map((c) => c.courseId) } }).lean();
  const courseMap = new Map(courseDocs.map((c) => [String(c._id), c]));
  const unknown = courses.find((c) => !courseMap.has(String(c.courseId)));
  if (unknown) throw ApiError.badRequest(`Course ${unknown.courseId} was not found.`);

  const addedCourseHours = courses.reduce((sum, c) => sum + Number(c.hours || 0), 0);
  if (addedCourseHours !== requestedNum) {
    throw ApiError.badRequest(
      `Course hours (${addedCourseHours}h) must equal the requested extra hours (${requestedNum}h).`,
    );
  }

  // Graduation check based on seed data (semesters 7 and 8 are graduating). Confirm this rule with your team.
  const isGraduating = Number(student.currentSemester || 0) >= 7;

  const schedule = await AdvisingSchedule.findOne({ student: student._id, term: term._id });
  const currentExtraTotal = schedule?.extraCreditHoursTotal || 0;
  const newExtraTotal = currentExtraTotal + requestedNum;

  if (!isGraduating && newExtraTotal > 3) {
    throw ApiError.badRequest(
      `Non-graduating students cannot exceed a total of 3 extra credit hours. Current extra total: ${currentExtraTotal}h.`,
    );
  }

  // hours of the courses already picked in the draft (each course counted once)
  let scheduleHours = 0;
  if (schedule?.entries?.length) {
    const offeringIds = [...new Set(schedule.entries.map((e) => String(e.offering)))];
    const offerings = await Offering.find({ _id: { $in: offeringIds } }).populate('course').lean();
    const counted = new Set();
    for (const o of offerings) {
      const cid = String(o.course?._id ?? o.course);
      if (o.course && !counted.has(cid)) {
        counted.add(cid);
        scheduleHours += Number(o.course.creditHours || 0);
      }
    }
  }

  const projectedTotalCredits = scheduleHours + newExtraTotal;
  if (projectedTotalCredits > 34) {
    throw ApiError.badRequest(
      `Total credit hours cannot exceed the absolute maximum of 34 hours (Projected: ${projectedTotalCredits}h).`,
    );
  }

  const storedCourses = courses.map((c) => ({
    courseId: String(c.courseId),
    code: courseMap.get(String(c.courseId)).code,
    hours: Number(c.hours),
    isRepeated: Boolean(c.isRepeated),
  }));
  const requestCost = storedCourses.reduce(
    (sum, c) => sum + c.hours * (c.isRepeated ? 1000 : 800),
    0,
  );
  const newRequest = {
    _id: new mongoose.Types.ObjectId(), // known before saving, so the notification can point to it (REQ-120)
    requestedHours: requestedNum,
    courses: storedCourses,
    totalCost: requestCost,
    requestedAt: new Date(),
    requestedBy: viewer._id,
    eligibility: {
      notOnProbation: true,
      isGraduatingWithinYear: isGraduating,
      extraHoursAfterRequest: newExtraTotal,
      extraHoursLimit: isGraduating ? null : 3,
      projectedTotalCredits,
      maxTotalCredits: 34,
      passed: true,
    },
    decision: { status: EXTRA_HOURS_DECISION.PENDING },
    // REQ-095: the first history entry
    history: [{ status: EXTRA_HOURS_DECISION.PENDING, by: viewer._id, at: new Date() }],
  };

  let saved = schedule;
  if (!schedule) {
    saved = await AdvisingSchedule.create({
      student: student._id,
      term: term._id,
      status: ADVISING_SCHEDULE_STATUS.DRAFT,
      extraCreditRequests: [newRequest],
      extraCreditHoursTotal: requestedNum,
      totalCreditHours: projectedTotalCredits,
      isGraduatingWithinYear: isGraduating,
      totalCost: requestCost,
      entries: [],
      createdBy: viewer._id,
      updatedBy: viewer._id,
    });
  } else {
    schedule.extraCreditRequests.push(newRequest);
    schedule.extraCreditHoursTotal = newExtraTotal;
    schedule.totalCreditHours = projectedTotalCredits;
    schedule.isGraduatingWithinYear = isGraduating;
    schedule.totalCost = (schedule.totalCost || 0) + requestCost;
    schedule.updatedBy = viewer._id;
    await schedule.save();
  }
  // REQ-087: the student is now "Pending Approval" until the Coordinator decides (approval.rule.js)
  await recomputeWorkflowState(student._id);
  // REQ-120: every active Coordinator hears that the request needs a decision (not the one who made it)
  await notifyEvent('extraHours.requested', {
    actor: viewer._id,
    requestId: newRequest._id,
    advisorName: viewer.fullName,
    studentName: student.user?.fullName,
  });

  return {
    requestId: String(newRequest._id),
    studentId,
    termId: String(term._id),
    requestedHours: requestedNum,
    totalCreditHours: projectedTotalCredits,
    totalCost: requestCost, // cost of this request only (the UI shows this)
    scheduleTotalCost: saved.totalCost, // cumulative cost for the term
  };
}

// REQ-086: filter value for requests whose settlement has not started yet (not approved, or no choice made)
export const SETTLEMENT_NOT_STARTED = 'not_started';

const personOf = (user) => (user?.fullName ? { fullName: user.fullName, role: user.role ?? null } : null);

// REQ-095: the request's status and decision history, oldest first. Requests saved before history[] existed
// get one worked out from their fields (submitted, the decision, the current settlement status).
function historyOf(r) {
  const stored = (r.history ?? []).map((h) => ({
    status: h.status,
    at: h.at ?? null,
    by: personOf(h.by),
    note: h.note ?? '',
  }));
  if (stored.length) return stored.sort((a, b) => new Date(a.at ?? 0) - new Date(b.at ?? 0));

  const derived = [
    { status: EXTRA_HOURS_DECISION.PENDING, at: r.requestedAt ?? null, by: personOf(r.requestedBy), note: '' },
  ];
  const decided = r.decision?.status;
  if (decided && decided !== EXTRA_HOURS_DECISION.PENDING) {
    derived.push({
      status: decided,
      at: r.decision?.decidedAt ?? null,
      by: personOf(r.decision?.decidedBy),
      note: r.decision?.note ?? '',
    });
  }
  if (r.settlement?.status) derived.push({ status: r.settlement.status, at: null, by: null, note: '' });
  return derived;
}

// REQ-095: which requests this viewer may see. Coordinators see all; Advisors see the requests of their
// assigned advising students and the ones they made; an advising student sees only their own.
// Returns { filter, keep(schedule, request) } or null when the viewer can see none.
async function viewerScope(viewer) {
  if (viewer.role === ROLES.COORDINATOR) return { filter: {}, keep: () => true };
  if (viewer.role === ROLES.ADVISOR) {
    const me = idOf(viewer._id);
    return {
      filter: {
        $or: [
          { student: { $in: (await Student.find({ advisor: viewer._id }).select('_id').lean()).map((x) => x._id) } },
          { 'extraCreditRequests.requestedBy': viewer._id },
        ],
      },
      keep: (schedule, r) => idOf(schedule.student?.advisor) === me || idOf(r.requestedBy) === me,
    };
  }
  if (viewer.role === ROLES.ADVISING_STUDENT) {
    const own = await Student.findOne({ user: viewer._id }).select('_id').lean();
    if (!own) return null;
    return { filter: { studentOwn: own._id }, keep: (schedule) => idOf(schedule.student) === idOf(own._id) };
  }
  return null;
}

// REQ-084: every extra-hours request with its student, advisor, courses, cost, eligibility,
// decision and settlement status. REQ-095: Coordinators see all, Advisors their students' requests,
// advising students their own; every row carries its status and decision history.
// REQ-085: studentId searches by student ID. REQ-086: advisorId (the requesting Advisor's user id),
// decision, settlementOption and settlementStatus filter the list. Filters combine (all must match).
export async function listExtraCreditRequests(
  viewer,
  { termId, decision, studentId, advisorId, settlementOption, settlementStatus, requestId } = {},
) {
  const scope = await viewerScope(viewer);
  if (!scope) return [];

  const filter = { 'extraCreditRequests.0': { $exists: true } };
  if (termId) filter.term = termId;
  // REQ-095: one request. An old request without an id is "<scheduleId>-<position>" (see the row id below).
  const legacyId = requestId ? /^([a-f\d]{24})-\d+$/i.exec(String(requestId)) : null;
  if (legacyId) filter._id = legacyId[1];
  else if (requestId) filter['extraCreditRequests._id'] = requestId;
  if (scope.filter.$or) filter.$or = scope.filter.$or;

  // REQ-085: search by student ID. Part of an ID also matches, so "64-12" finds 64-12345.
  const idSearch = String(studentId ?? '').trim();
  if (idSearch && viewer.role !== ROLES.ADVISING_STUDENT) {
    const students = await Student.find({ studentId: new RegExp(escapeRegex(idSearch)) })
      .select('_id')
      .lean();
    if (students.length === 0) return [];
    filter.student = { $in: students.map((x) => x._id) };
  }
  if (scope.filter.studentOwn) filter.student = scope.filter.studentOwn;

  const schedules = await AdvisingSchedule.find(filter)
    .populate({
      path: 'student',
      select: 'studentId major user advisor',
      populate: [
        { path: 'user', select: 'fullName email' },
        { path: 'advisor', select: 'fullName email' },
      ],
    })
    .populate('term', 'season academicYear')
    .populate('extraCreditRequests.requestedBy', 'fullName email role')
    .populate('extraCreditRequests.decision.decidedBy', 'fullName role')
    .populate('extraCreditRequests.history.by', 'fullName role')
    .lean();

  const isCoordinator = viewer.role === ROLES.COORDINATOR;
  const isAdvisor = viewer.role === ROLES.ADVISOR;
  const rows = [];
  for (const schedule of schedules) {
    (schedule.extraCreditRequests ?? []).forEach((r, index) => {
      const rowId = r._id ? idOf(r._id) : `${idOf(schedule)}-${index}`;
      if (requestId && rowId !== String(requestId)) return;
      if (!scope.keep(schedule, r)) return;

      const status = r.decision?.status ?? EXTRA_HOURS_DECISION.PENDING;
      if (decision && status !== decision) return;

      // the Advisor who made the request; older requests without requestedBy fall back to the student's advisor
      const advisorUser = r.requestedBy?._id ? r.requestedBy : schedule.student?.advisor;
      if (advisorId && idOf(advisorUser) !== String(advisorId)) return;

      const settlement = {
        status: r.settlement?.status ?? null,
        option: r.settlement?.option ?? null,
        method: r.settlement?.method ?? null,
      };
      if (settlementOption && settlement.option !== settlementOption) return;
      if (settlementStatus === SETTLEMENT_NOT_STARTED) {
        if (settlement.status) return;
      } else if (settlementStatus && settlement.status !== settlementStatus) return;

      const items = (r.courses ?? []).map((c) => {
        const rate = c.isRepeated
          ? EXTRA_HOURS_RATES.REPEATED_COURSE_PER_HOUR
          : EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;
        return {
          courseId: idOf(c.courseId),
          code: c.code ?? '',
          hours: c.hours,
          isRepeated: Boolean(c.isRepeated),
          rate,
          cost: Number(c.hours || 0) * rate,
        };
      });

      rows.push({
        id: rowId,
        // REQ-087: only a Coordinator decides, only a pending request, and only one saved with an id
        // (requests saved by early REQ-083 code have none)
        canDecide: isCoordinator && Boolean(r._id) && status === EXTRA_HOURS_DECISION.PENDING,
        // REQ-096: an Advisor may withdraw a request only before the Coordinator decides
        // (the scope above already limits Advisors to their students' requests and their own)
        canWithdraw: isAdvisor && Boolean(r._id) && status === EXTRA_HOURS_DECISION.PENDING,
        legacy: !r._id,
        scheduleId: idOf(schedule),
        student: {
          studentId: schedule.student?.studentId ?? '',
          fullName: schedule.student?.user?.fullName ?? '',
          email: schedule.student?.user?.email ?? '',
          major: schedule.student?.major ?? null,
        },
        advisor: advisorUser?.fullName
          ? { id: idOf(advisorUser), fullName: advisorUser.fullName, email: advisorUser.email }
          : null,
        term: schedule.term
          ? { id: idOf(schedule.term), label: `${schedule.term.season} ${schedule.term.academicYear}` }
          : null,
        requestedHours: r.requestedHours,
        courses: items,
        totalCost: r.totalCost ?? items.reduce((sum, c) => sum + c.cost, 0),
        eligibility: r.eligibility ?? null,
        decision: {
          status,
          decidedAt: r.decision?.decidedAt ?? null,
          note: r.decision?.note ?? '',
        },
        settlement,
        history: historyOf(r),
        requestedAt: r.requestedAt ?? null,
      });
    });
  }

  rows.sort((a, b) => new Date(b.requestedAt ?? 0) - new Date(a.requestedAt ?? 0));
  return rows;
}

// REQ-095: one extra-hours request with its status and decision history, if this viewer may see it
export async function getExtraCreditRequest(viewer, requestId) {
  const [row] = await listExtraCreditRequests(viewer, { requestId });
  if (!row) throw ApiError.notFound('This extra-hours request was not found');
  return row;
}

// REQ-087: the itemized cost of a request, worked out again from its courses and the current rates
const itemizedCost = (request) =>
  (request.courses ?? []).reduce(
    (sum, c) =>
      sum +
      Number(c.hours || 0) *
        (c.isRepeated
          ? EXTRA_HOURS_RATES.REPEATED_COURSE_PER_HOUR
          : EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR),
    0,
  );

// REQ-087: why a pending request can no longer be approved, or null when it still can.
// Approval confirms the eligibility rules (REQ-083) and the itemized cost as they are now.
function approvalProblem(student, schedule, request) {
  const standing = String(student.academicStanding ?? '').toLowerCase();
  if (standing.includes('probation')) {
    return 'The student is now on academic probation, so extra hours cannot be approved. Reject the request instead.';
  }
  if (request.eligibility && request.eligibility.passed === false) {
    return 'This request did not pass the eligibility checks. Reject the request instead.';
  }
  const graduating = request.eligibility?.isGraduatingWithinYear ?? schedule.isGraduatingWithinYear;
  if (!graduating && Number(schedule.extraCreditHoursTotal ?? 0) > 3) {
    return 'The student would have more than 3 extra hours this term, the most allowed for a student not graduating within a year.';
  }
  if (Number(schedule.totalCreditHours ?? 0) > 34) {
    return 'The student would have more than 34 credit hours this term, the absolute maximum.';
  }
  if (itemizedCost(request) !== Number(request.totalCost)) {
    return 'The itemized cost does not match the request total. Reject it and ask the advisor to request again.';
  }
  return null;
}

// REQ-087: the Coordinator approves or rejects a pending extra-hours request with a response note.
// Approval makes the request available for the student to settle (settlement status "awaiting payment choice").
// It does NOT activate the extra hours or add the courses to the usable schedule; settlement does that later.
// Rejection releases the request's hours and cost from the term totals, so the advisor can request again.
export async function decideExtraCreditRequest(viewer, requestId, { decision, note }) {
  const schedule = await AdvisingSchedule.findOne({ 'extraCreditRequests._id': requestId }).lean();
  const request = schedule?.extraCreditRequests?.find((r) => idOf(r._id) === String(requestId));
  if (!request) throw ApiError.notFound('This extra-hours request was not found');

  const current = request.decision?.status ?? EXTRA_HOURS_DECISION.PENDING;
  if (current !== EXTRA_HOURS_DECISION.PENDING) {
    throw ApiError.conflict(`This request was already ${current}. Only a pending request can be decided`);
  }

  const student = await Student.findById(schedule.student)
    .select('user studentId academicStanding')
    .lean();
  if (!student) throw ApiError.notFound('The student of this request was not found');

  const approving = decision === EXTRA_HOURS_DECISION.APPROVED;
  if (approving) {
    const problem = approvalProblem(student, schedule, request);
    if (problem) throw ApiError.conflict(problem);
  }

  const decidedAt = new Date();
  const update = {
    $set: {
      'extraCreditRequests.$.decision': {
        status: decision,
        decidedBy: viewer._id,
        decidedAt,
        note,
      },
      updatedBy: viewer._id,
    },
  };
  // REQ-095: append the decision (and, on approval, the start of settlement) to the request's history
  const historyEntries = [{ status: decision, by: viewer._id, at: decidedAt, note }];
  if (!request.history?.length) {
    // a request made before history[] existed: record its submission first
    historyEntries.unshift({
      status: EXTRA_HOURS_DECISION.PENDING,
      by: request.requestedBy,
      at: request.requestedAt ?? decidedAt,
    });
  }
  if (approving) {
    update.$set['extraCreditRequests.$.settlement'] = {
      status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    };
    // automatic step: no "by", so the history does not show the Coordinator twice
    historyEntries.push({ status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, at: decidedAt });
  }
  update.$push = { 'extraCreditRequests.$.history': { $each: historyEntries } };
  if (!approving) {
    update.$inc = {
      extraCreditHoursTotal: -Number(request.requestedHours || 0),
      totalCreditHours: -Number(request.requestedHours || 0),
      totalCost: -Number(request.totalCost || 0),
    };
  }

  // only while it is still pending, so two Coordinators cannot decide the same request twice
  const saved = await AdvisingSchedule.findOneAndUpdate(
    {
      _id: schedule._id,
      extraCreditRequests: {
        $elemMatch: { _id: request._id, 'decision.status': EXTRA_HOURS_DECISION.PENDING },
      },
    },
    update,
    { returnDocument: 'after' },
  ).lean();
  if (!saved) {
    throw ApiError.conflict('This request was decided by someone else meanwhile. Reload it to see the decision');
  }

  await recomputeWorkflowState(student._id);
  await notifyEvent('extraHours.decided', {
    users: [student.user],
    actor: viewer._id,
    requestId: request._id,
    decision,
    note,
  });

  return {
    id: idOf(request._id),
    decision: { status: decision, decidedAt, note },
    settlement: approving
      ? { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, option: null, method: null }
      : { status: null, option: null, method: null },
  };
}

// REQ-096: an Advisor withdraws an extra-hours request before the Coordinator decides.
// Only a pending request can be withdrawn: an approved, rejected, paid or deferred one cannot (approved requests use
// the cancellation or refund flow). Like a rejection, withdrawing releases the request's hours and cost from the
// term totals, so the advisor can request again.
export async function withdrawExtraCreditRequest(viewer, requestId) {
  const schedule = await AdvisingSchedule.findOne({ 'extraCreditRequests._id': requestId }).lean();
  const request = schedule?.extraCreditRequests?.find((r) => idOf(r._id) === String(requestId));
  if (!request) throw ApiError.notFound('This extra-hours request was not found');

  const student = await Student.findById(schedule.student).select('user advisor').lean();
  if (!student) throw ApiError.notFound('The student of this request was not found');

  // the Advisor who made the request, or the student's current Advisor
  const me = idOf(viewer._id);
  if (idOf(request.requestedBy) !== me && idOf(student.advisor) !== me) {
    throw ApiError.forbidden('You can only withdraw requests for advising students assigned to you');
  }

  const current = request.decision?.status ?? EXTRA_HOURS_DECISION.PENDING;
  if (current !== EXTRA_HOURS_DECISION.PENDING) {
    throw ApiError.conflict(
      current === EXTRA_HOURS_DECISION.APPROVED
        ? 'This request was already approved, so it cannot be withdrawn. Approved requests use the cancellation or refund flow'
        : `This request was already ${current}, so it cannot be withdrawn`,
    );
  }

  const at = new Date();
  const historyEntries = [{ status: EXTRA_HOURS_DECISION.WITHDRAWN, by: viewer._id, at }];
  if (!request.history?.length) {
    // a request made before history[] existed: record its submission first
    historyEntries.unshift({
      status: EXTRA_HOURS_DECISION.PENDING,
      by: request.requestedBy,
      at: request.requestedAt ?? at,
    });
  }

  // only while it is still pending, so a withdrawal and a Coordinator decision cannot both happen
  const saved = await AdvisingSchedule.findOneAndUpdate(
    {
      _id: schedule._id,
      extraCreditRequests: {
        $elemMatch: { _id: request._id, 'decision.status': EXTRA_HOURS_DECISION.PENDING },
      },
    },
    {
      $set: {
        'extraCreditRequests.$.decision': { status: EXTRA_HOURS_DECISION.WITHDRAWN, decidedAt: at },
        updatedBy: viewer._id,
      },
      $push: { 'extraCreditRequests.$.history': { $each: historyEntries } },
      $inc: {
        extraCreditHoursTotal: -Number(request.requestedHours || 0),
        totalCreditHours: -Number(request.requestedHours || 0),
        totalCost: -Number(request.totalCost || 0),
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!saved) {
    throw ApiError.conflict(
      'The Coordinator decided this request meanwhile, so it cannot be withdrawn. Reload it to see the decision',
    );
  }

  // the student is no longer "Pending Approval" for this request (approval.rule.js)
  await recomputeWorkflowState(student._id);

  return {
    id: idOf(request._id),
    decision: { status: EXTRA_HOURS_DECISION.WITHDRAWN, decidedAt: at, note: '' },
    settlement: { status: null, option: null, method: null },
  };
}
