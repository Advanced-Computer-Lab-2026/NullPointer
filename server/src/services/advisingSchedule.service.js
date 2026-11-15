import AcademicRecord from '../models/AcademicRecord.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import Preference from '../models/Preference.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { runInTransaction } from '../utils/transaction.js';
import {
  ROLES,
  ADVISING_SCHEDULE_STATUS,
  SLOT_TYPE_VALUES,
  SCHEDULE_ACTIVITY_ACTIONS,
} from '../config/constants.js';
import { findTermById, findOpenAdvisingTerm } from './termLookup.js';
import { pendingSlotChangeBlockers } from './slotChangeRequest.service.js';
import { isAdvisingOpen, PREFERENCES_DISCLAIMER } from './preference.service.js';
import { toSessions, buildWeeklyCalendar, summarizeCourses } from './schedule.service.js';
import { getCourseHours, sessionPlan } from './scheduleTemplateRules.js';
import { extraHoursProcessingBlockers } from './extraHours.service.js';
import { recordScheduleActivity } from './scheduleActivity.service.js';
import {
  bachelorAddProblem,
  bachelorTermIssues,
  bachelorTermOf,
  isOutsideProject,
} from './bachelorTerm.js';
import {
  creditHourBlockers,
  mandatoryCandidatesFor,
  mandatoryCourseIssues,
  mandatoryFirstProblem,
  missingMandatoryCourses,
  notOfferedMandatoryCourses,
} from './advisingCourses.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import { notifyEvent } from './notification.service.js';
import { seatChanges, applySeatChanges } from './advisingSeats.js';
import { academicIssues } from './draftValidation.js';
import { addedCourseIssues } from './draftCourseIssues.js';
import { assertDraftEditable, canEditDraft, canReopenSchedule } from './draftAccess.js';
import { codeKey } from '../utils/courseCode.js';

// REQ-062: an Advisor or Coordinator creates an open (empty) draft schedule for an advising student,
// while seeing the student's submitted scheduling preferences (REQ-057). Preferences are optional.
// Courses and slots are then added in the draft editor (REQ-063, 075-078): every save (REQ-074) takes the seats of
// newly assigned slots and gives back the seats of removed ones (advisingSeats.js).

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
          // REQ-082: a processed schedule that was reopened and is a draft again
          reopened:
            Boolean(schedule.reopenedAt) && schedule.status === ADVISING_SCHEDULE_STATUS.DRAFT,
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

// Student.workflowStatus and blockingStep are derived (schema.md decision 17): after every action that changes the
// schedule, recomputeWorkflowState() works them out from the rules in services/workflowRules/
// (advisingSchedule.rule.js for draft, ready and processed; reopened.rule.js for a reopened draft).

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
  if (existing) throw alreadyExists();

  let schedule;
  try {
    schedule = await AdvisingSchedule.create({
      student: student._id,
      term: term._id,
      status: ADVISING_SCHEDULE_STATUS.DRAFT,
      entries: [],
      seatsHeld: true, // no slots yet, so every seat it lists (none) is held (REQ-076)
      createdBy: viewer._id,
      updatedBy: viewer._id,
    });
  } catch (err) {
    if (err?.code === 11000) throw alreadyExists(); // created by someone else at the same moment
    throw err;
  }
  await recomputeWorkflowState(student._id);
  return present(student, term, preference, schedule.toObject?.() ?? schedule);
}

// ---------------------------------------------------------------------------
// REQ-074: save an incomplete draft and continue editing it later
// ---------------------------------------------------------------------------
// Saving keeps whatever has been picked so far, even if courses or slots are still missing.
// Each save also takes a seat in every newly assigned slot and gives back the seat of every removed one, in one
// transaction with the new entries (REQ-076/077/078, advisingSeats.js); overlapping slots are never saved.
// Completeness and the other checks run before marking ready and processing (REQ-079). Only drafts can be edited.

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

// A draft can be edited before the advising deadline. After it, only the Coordinator can reopen a processed
// schedule (REQ-082) and edit the reopened draft until it is marked ready again (team decision, draftAccess.js).
const canEdit = canEditDraft;
const canReopen = canReopenSchedule;

// REQ-071/075: the courses whose slots may be assigned, as code keys. A course gets into the draft only by being chosen:
// as a mandatory course (REQ-063, `mandatoryCourses`) or as an added eligible course (REQ-071, `addedCourses`); a course
// the saved draft already holds stays assignable (drafts saved before REQ-071 kept their courses). In the bachelor term
// the bachelor project's approved courses are chosen by the project itself (REQ-060, bachelorTermOf).
function chosenCourseKeys(schedule, bachelor) {
  return new Set(
    [
      ...(schedule.mandatoryCourses ?? []),
      ...(schedule.addedCourses ?? []),
      ...(bachelor?.allowedCodes ?? []),
      ...(schedule.entries ?? []).map((e) => e.courseCode),
    ].map(codeKey),
  );
}

// The chosen courses as stored codes, for the editor (it lists only these courses, REQ-075).
function chosenCourseCodes(schedule, bachelor) {
  const codes = new Map();
  for (const code of [
    ...(schedule.mandatoryCourses ?? []),
    ...(schedule.addedCourses ?? []),
    ...(bachelor?.allowedCodes ?? []),
    ...(schedule.entries ?? []).map((e) => e.courseCode),
  ]) {
    if (code && !codes.has(codeKey(code))) codes.set(codeKey(code), code);
  }
  return [...codes.values()];
}

// The reason the new entries may not be saved because a course was never chosen, or null.
function notChosenProblem(schedule, bachelor, entries) {
  const chosen = chosenCourseKeys(schedule, bachelor);
  const outside = entries.find((e) => !chosen.has(codeKey(e.courseCode)));
  if (!outside) return null;
  return (
    `${outside.courseCode} is not a course of this draft. Choose it as a mandatory course or add it under ` +
    'Other courses first, then pick its slots'
  );
}

// The term's published offerings (what can be picked) plus any offering the draft already uses.
// With `student`, also the student's mandatory courses for the term (REQ-061/063), which the checks below need.
async function offeringsFor(term, entries = [], student = null) {
  const usedIds = entries.map((e) => e.offering);
  const offerings = await Offering.find({
    $or: [{ term: term._id, isPublished: true }, { _id: { $in: usedIds } }],
  }).lean();
  const courses = await Course.find({ _id: { $in: offerings.map((o) => o.course) } }).lean();
  const mandatory = student ? (await mandatoryCandidatesFor(student, term)).candidates : [];
  // REQ-060: the student's bachelor term (null for a normal term), docs/schema.md "Bachelor term"
  const bachelor = student ? await bachelorTermOf(student._id, term) : null;
  // REQ-079: the student's academic record, for the prerequisite check
  const records = student
    ? await AcademicRecord.find({ student: student._id }).populate('course', 'code name').lean()
    : null;
  return {
    offeringsById: byId(offerings),
    coursesById: byId(courses),
    mandatory,
    bachelor,
    records,
    student, // REQ-079: the major check
  };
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

function presentDraft(viewer, student, term, schedule, catalogue) {
  const { offeringsById, coursesById } = catalogue;
  const sessions = toSessions(schedule, offeringsById, coursesById);
  const offerings = [...offeringsById.values()]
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
      isEditable: canEdit(term, schedule, viewer),
      canReopen: canReopen(term, schedule, viewer), // REQ-082
      // REQ-071/075: the courses whose slots can be assigned (the editor lists only these)
      chosenCourses: chosenCourseCodes(schedule, catalogue.bachelor),
      entries: (schedule.entries ?? []).map((e) => ({
        offeringId: idOf(e.offering),
        slotId: idOf(e.slotId),
        week: e.week ?? null,
      })),
      // send this back when saving, so two people cannot overwrite each other's work
      version: schedule.updatedAt ? new Date(schedule.updatedAt).toISOString() : null,
      revision: schedule.version ?? 1, // REQ-082: +1 at every reopening
      updatedAt: schedule.updatedAt ?? null,
      processedAt: schedule.processedAt ?? null, // REQ-081
      // REQ-082: the latest reopening, while the schedule is a draft again
      reopened:
        schedule.reopenedAt && schedule.status === ADVISING_SCHEDULE_STATUS.DRAFT
          ? { at: schedule.reopenedAt, reason: schedule.reopenReason ?? '' }
          : null,
    },
    ...buildWeeklyCalendar(sessions),
    registered: summarizeCourses(sessions),
    offerings,
    // REQ-079/080/081: every validation issue, and what the schedule can do next
    readiness: readinessOf(viewer, schedule, term, catalogue),
  };
}

// GET: the draft as saved so far, with the term's offerings to pick from.
export async function getDraft(viewer, studentId, { termId } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  const catalogue = await offeringsFor(term, schedule.entries, student);
  return presentDraft(viewer, student, term, schedule, {
    ...catalogue,
    ...(await scheduleChecks(schedule, student, catalogue)),
  });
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

// REQ-076/077: the overlapping slots among `entries` as [{ path, message }] (empty = no clash).
// Two every-other-week slots in different weeks (A and B) never meet, so they do not clash.
function clashProblems(entries, { offeringsById, coursesById }) {
  const { days } = buildWeeklyCalendar(toSessions({ entries }, offeringsById, coursesById));
  return days
    .filter((day) => day.sessions.some((s) => s.hasClash))
    .map((day) => ({
      path: 'entries',
      message: `Overlapping slots on ${day.day}: ${day.sessions
        .filter((s) => s.hasClash)
        .map((s) => `${s.courseCode} ${s.type} ${s.startTime}-${s.endTime}`)
        .join(', ')}`,
    }));
}

// "CSEN 501 lecture 2 (Sunday 08:30)", for messages about one slot.
function slotLabel(entry, { offeringsById }) {
  const slot = offeringsById
    .get(idOf(entry.offering))
    ?.slots?.find((s) => idOf(s) === idOf(entry.slotId));
  return slot
    ? `${entry.courseCode} ${slot.type} ${slot.groupNumber} (${slot.day} ${slot.startTime})`
    : `${entry.courseCode} ${entry.slotType}`;
}

// PUT: save the draft as it is now (it may still be incomplete) and keep editing later.
// REQ-076/077/078: the slots assigned, changed and removed since the last save take and give back their seats here.
export async function saveDraft(viewer, studentId, { termId, entries: picks = [], version } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  assertDraftEditable(term, schedule, viewer);

  const catalogue = await offeringsFor(term, schedule.entries, student);
  const missing = picks.filter((p) => !catalogue.offeringsById.has(String(p.offeringId)));
  if (missing.length) {
    const extra = await Offering.find({ _id: { $in: missing.map((p) => p.offeringId) } }).lean();
    extra.forEach((o) => catalogue.offeringsById.set(idOf(o), o));
  }
  const entries = toEntries(picks, term, catalogue);
  // REQ-060: in the bachelor term only the bachelor project's approved courses can be added
  const outsideProject = bachelorAddProblem(catalogue.bachelor, schedule.entries, entries);
  if (outsideProject)
    throw ApiError.badRequest(outsideProject, [{ path: 'entries', message: outsideProject }]);
  // REQ-063: mandatory courses are chosen before the other courses
  const notFirst = mandatoryFirstProblem(schedule, term, entries, catalogue);
  if (notFirst) throw ApiError.badRequest(notFirst, [{ path: 'entries', message: notFirst }]);
  // REQ-071/075: slots are assigned only for a chosen course (mandatory, added, or already in the draft)
  const notChosen = notChosenProblem(schedule, catalogue.bachelor, entries);
  if (notChosen) throw ApiError.badRequest(notChosen, [{ path: 'entries', message: notChosen }]);

  // REQ-076/077: two overlapping slots are never saved
  const clashes = clashProblems(entries, catalogue);
  if (clashes.length) {
    throw ApiError.badRequest(`${clashes[0].message}. Change one of them before saving`, clashes);
  }

  // One transaction: the seat changes and the new entries are saved together, or not at all.
  // Only a draft that nobody else saved since this editor loaded it is overwritten.
  const filter = { _id: schedule._id, status: ADVISING_SCHEDULE_STATUS.DRAFT };
  if (version) filter.updatedAt = new Date(version);
  // a draft saved before REQ-076 held no seats: this save takes one for every slot (advisingSeats.js)
  const changes = seatChanges(schedule.entries, entries, Boolean(schedule.seatsHeld));
  const saved = await runInTransaction(async (session) => {
    await applySeatChanges(changes, (entry) => slotLabel(entry, catalogue), session);
    const updated = await AdvisingSchedule.findOneAndUpdate(
      filter,
      { $set: { entries, seatsHeld: true, updatedBy: viewer._id } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean();
    if (!updated) {
      throw ApiError.conflict(
        'This draft was changed by someone else since you opened it. Reload it and try again',
      );
    }
    return updated;
  });
  // The offerings are read again, so the seats left that the editor shows include this save.
  const [, fresh] = await Promise.all([
    recomputeWorkflowState(student._id),
    offeringsFor(term, entries, student),
  ]);
  return presentDraft(viewer, student, term, saved, {
    ...fresh,
    ...(await scheduleChecks(saved, student, fresh)),
  });
}

// ---------------------------------------------------------------------------
// REQ-075: select a course and view its slots with their remaining capacities
// ---------------------------------------------------------------------------

// GET: one offering of the draft's term, read fresh, with every lecture, tutorial and lab slot, the seats left in
// each, and which ones the saved draft already holds.
export async function getOfferingSlots(viewer, studentId, offeringId, { termId } = {}) {
  const { term, schedule } = await draftFor(viewer, studentId, termId);
  const offering = await Offering.findOne({ _id: offeringId, term: term._id }).lean();
  const used = (schedule.entries ?? []).some((e) => idOf(e.offering) === offeringId);
  if (!offering || (!offering.isPublished && !used)) {
    throw ApiError.notFound(`This course is not a published offering in ${termLabel(term)}`);
  }
  const course = (await Course.find({ _id: { $in: [offering.course] } }).lean())[0] ?? {};
  const assigned = new Map(
    (schedule.entries ?? [])
      .filter((e) => idOf(e.offering) === offeringId)
      .map((e) => [idOf(e.slotId), e.week ?? null]),
  );
  return {
    offering: {
      id: idOf(offering),
      code: course.code ?? '',
      name: course.name ?? '',
      creditHours: course.creditHours ?? 0,
      instructors: offering.instructors ?? [],
      isPublished: offering.isPublished,
    },
    // the lecture, tutorial and lab sessions the course needs each week (2 hours = 1 session)
    needs: sessionPlan(getCourseHours(course)),
    slots: [...(offering.slots ?? [])]
      .sort(
        (a, b) =>
          SLOT_TYPE_VALUES.indexOf(a.type) - SLOT_TYPE_VALUES.indexOf(b.type) ||
          a.groupNumber - b.groupNumber,
      )
      .map((slot) => {
        const view = slotView(slot);
        return {
          ...view,
          isFull: view.remainingCapacity <= 0,
          isAssigned: assigned.has(view.id),
          week: assigned.get(view.id) ?? null,
        };
      }),
  };
}

// The checks that need the database, in two groups (REQ-079/080/081):
//   hours     REQ-063/073: hours above the allowance that no approved extra-hours request covers. A problem of the
//             schedule itself: shown in the draft and blocking Ready for Student Review, like the other issues.
//   requests  REQ-081: requests that must be settled before processing, but not before the student's review: an
//             extra-hours request waiting for the Coordinator or for the student's payment choice (REQ-083 to 092),
//             and a pending slot-change request (REQ-040).
async function scheduleChecks(schedule, student, catalogue) {
  const [hours, extraHours, slotChanges] = await Promise.all([
    creditHourBlockers(student, schedule, catalogue),
    extraHoursProcessingBlockers(schedule.student, schedule.term),
    pendingSlotChangeBlockers(schedule._id),
  ]);
  return { hours, requests: [...extraHours, ...slotChanges] };
}

// ---------------------------------------------------------------------------
// REQ-080: mark a complete and valid draft as Ready for Student Review
// ---------------------------------------------------------------------------
// The draft must have at least one course, exactly the lecture, tutorial and lab sessions each picked
// course needs (sessionPlan() of REQ-028: 2 hours = 1 weekly session, a leftover odd hour = 1 session
// every other week, in week A or B), only published offerings of the term, and no timetable clash.
// validateDraft() checks these, the mandatory courses (REQ-063) and the prerequisites and capacity (REQ-079).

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
// `mandatory` (the student's mandatory courses, REQ-061/063) is optional: without it they are not checked.
// `bachelor` (REQ-060, bachelorTermOf()) is optional too: in the bachelor term only the project's courses may be in it.
// `records` (the student's academic record) is optional too: with it, prerequisites are checked (REQ-079).
export function validateDraft(
  schedule,
  term,
  { offeringsById, coursesById, mandatory = [], bachelor = null, records = null, student = null },
) {
  const issues = [];
  const entries = schedule.entries ?? [];
  if (!entries.length) {
    return [
      { code: 'EMPTY', message: 'Add at least one course before marking the schedule ready' },
      // REQ-071/079: a course that was added but has no slots yet is reported even before any slot is picked
      ...addedCourseIssues(schedule, term, { offeringsById, coursesById }),
      // REQ-079: every issue is listed, so the mandatory courses still to add are too
      ...mandatoryIssues(schedule, term, { offeringsById, coursesById, mandatory, bachelor }),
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
  issues.push(...bachelorTermIssues(bachelor, entries));
  // REQ-079: prerequisites, courses already passed, the student's major, the term's season, and capacity
  issues.push(
    ...academicIssues({ schedule, term, student, records, offeringsById, coursesById }),
  );
  issues.push(...addedCourseIssues(schedule, term, { offeringsById, coursesById })); // REQ-071/079
  issues.push(...mandatoryIssues(schedule, term, { offeringsById, coursesById, mandatory, bachelor }));
  return issues;
}

// REQ-061/063/079: a mandatory course offered this term but left out, or chosen without slots.
function mandatoryIssues(schedule, term, { offeringsById, coursesById, mandatory, bachelor }) {
  const catalogue = { offeringsById, coursesById, mandatory };
  // mandatoryCourseIssues lists the left-out courses first, in the order of missingMandatoryCourses
  const leftOut = missingMandatoryCourses(schedule, term, catalogue);
  return mandatoryCourseIssues(schedule, term, catalogue).map((issue, i) => {
    // In the bachelor term a mandatory course can only be taken as one of the project's courses (REQ-060)
    const code = issue.code === 'MANDATORY_LEFT_OUT' ? leftOut[i]?.courseCode : null;
    return code && isOutsideProject(bachelor, code)
      ? {
          ...issue,
          message: `${code} is mandatory: in the bachelor term it can only be taken as one of the bachelor project's courses, so add it there or request its removal`,
        }
      : issue;
  });
}

// `catalogue.hours` count like the schedule's own issues (they block marking ready); `catalogue.requests`
// (scheduleChecks) only stop processing, so they are listed once the schedule is ready for review.
function readinessOf(viewer, schedule, term, catalogue) {
  const issues = [...validateDraft(schedule, term, catalogue), ...(catalogue.hours ?? [])];
  const requests = catalogue.requests ?? [];
  const ready = schedule.status === ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW;
  const canMark = canEdit(term, schedule, viewer) && !issues.length;
  const canProcess = ready && !issues.length && !requests.length;
  return {
    canMarkReady: canMark,
    canProcess,
    issues: ready ? [...issues, ...requests] : issues,
    // REQ-079: what the advisor should know but does not block the schedule
    notes: notOfferedMandatoryCourses(term, catalogue).map((c) => ({
      code: 'MANDATORY_NOT_OFFERED',
      message: `${c.courseCode} is mandatory but has no published offering in this term, so it cannot be taken now`,
    })),
    checkedAt: new Date(),
  };
}

// ---------------------------------------------------------------------------
// REQ-079: every validation issue of a draft before it is processed
// ---------------------------------------------------------------------------
// Missing mandatory courses and missing required slots, prerequisites, unpublished offerings, timetable clashes,
// capacity (validateDraft), the credit hours above the allowance and, once the schedule is ready for review, the open
// extra-hours or slot-change requests (scheduleChecks).

// GET: the validation issues of the saved schedule, checked now.
export async function getValidation(viewer, studentId, { termId } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  const catalogue = await offeringsFor(term, schedule.entries, student);
  return readinessOf(viewer, schedule, term, {
    ...catalogue,
    ...(await scheduleChecks(schedule, student, catalogue)),
  });
}

// POST: mark the saved draft Ready for Student Review. The student can then see it (read-only).
export async function markReadyForReview(viewer, studentId, { termId, version } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.DRAFT) {
    throw ApiError.conflict('Only a draft can be marked ready for review');
  }
  assertDraftEditable(term, schedule, viewer);
  const catalogue = await offeringsFor(term, schedule.entries, student);
  // REQ-079/080: every issue of the schedule itself, the hours above the allowance included
  const { hours } = await scheduleChecks(schedule, student, catalogue);
  const issues = [...validateDraft(schedule, term, catalogue), ...hours];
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
  // REQ-076/048: from Ready for Student Review every slot holds its seat. A draft saved before REQ-076 (never saved
  // since) takes them now, in the same transaction as the status change; a full slot refuses it with a 409.
  const toTake = schedule.seatsHeld ? [] : seatChanges([], schedule.entries ?? []).added;
  const saved = await runInTransaction(async (session) => {
    await applySeatChanges({ added: toTake, removed: [] }, (e) => slotLabel(e, catalogue), session);
    const updated = await AdvisingSchedule.findOneAndUpdate(
      filter,
      {
        $set: {
          status: ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
          seatsHeld: true,
          updatedBy: viewer._id,
        },
      },
      { returnDocument: 'after', runValidators: true, session },
    ).lean();
    if (!updated) {
      throw ApiError.conflict('This draft was changed since you opened it. Reload it and try again');
    }
    return updated;
  });
  await recomputeWorkflowState(student._id);
  await notifyEvent('advising.readyForReview', {
    users: [student.user?._id],
    actor: viewer._id,
    requestId: saved._id,
  });
  return presentDraft(viewer, student, term, saved, {
    ...catalogue,
    ...(await scheduleChecks(saved, student, catalogue)),
  });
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
  const catalogue = await offeringsFor(term, schedule.entries, student);
  // REQ-063 hours, REQ-083 to 092 open extra-hours requests, REQ-040 pending slot-change requests
  const { hours, requests } = await scheduleChecks(schedule, student, catalogue);
  const issues = [...validateDraft(schedule, term, catalogue), ...hours, ...requests];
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
  await recomputeWorkflowState(student._id);
  // REQ-123: the history entry is written after the save; it never throws, so it cannot undo the processing
  await recordScheduleActivity({
    schedule: saved,
    action: SCHEDULE_ACTIVITY_ACTIONS.PROCESSED,
    performedBy: viewer,
  });
  await notifyEvent('schedule.processed', {
    users: [student.user?._id],
    actor: viewer._id,
    requestId: saved._id,
  });
  return presentDraft(viewer, student, term, saved, {
    ...catalogue,
    ...(await scheduleChecks(saved, student, catalogue)),
  });
}

// ---------------------------------------------------------------------------
// REQ-082: reopen a processed schedule and give a reason
// ---------------------------------------------------------------------------
// Before the advising deadline an Advisor or the Coordinator can reopen; after it, only the Coordinator.
// The schedule goes back to Draft, so the student no longer sees it (REQ-031 hides drafts) until it is completed,
// validated and marked Ready for Student Review again. Its seats are kept. The reason is stored with every reopening.
// The reopening is also written to the shared activity log (ScheduleActivity, REQ-123 to 126).

export async function reopenSchedule(viewer, studentId, { termId, version, reason } = {}) {
  const { student, term, schedule } = await draftFor(viewer, studentId, termId);
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.PROCESSED) {
    throw ApiError.conflict('Only a processed schedule can be reopened');
  }
  if (!canReopen(term, schedule, viewer)) {
    throw ApiError.forbidden(
      'After the advising deadline, only the Coordinator can reopen a schedule',
    );
  }
  if (version && new Date(version).getTime() !== new Date(schedule.updatedAt).getTime()) {
    throw ApiError.conflict(
      'This schedule was changed since you opened it. Reload it and try again',
    );
  }

  const now = new Date();
  const text = reason.trim();
  const saved = await AdvisingSchedule.findOneAndUpdate(
    {
      _id: schedule._id,
      status: ADVISING_SCHEDULE_STATUS.PROCESSED,
      updatedAt: schedule.updatedAt,
    },
    {
      $set: {
        status: ADVISING_SCHEDULE_STATUS.DRAFT,
        reopenedBy: viewer._id,
        reopenedAt: now,
        reopenReason: text,
        updatedBy: viewer._id,
        // older schedules have no version yet: they count as version 1
        version: (schedule.version ?? 1) + 1,
      },
      $unset: { processedAt: '', processedBy: '' },
      $push: { reopenings: { reason: text, by: viewer._id, at: now } },
    },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!saved) {
    throw ApiError.conflict(
      'This schedule was changed since you opened it. Reload it and try again',
    );
  }
  await recomputeWorkflowState(student._id);
  // REQ-123/124: the reopening and its reason in the schedule's history (never throws)
  await recordScheduleActivity({
    schedule: saved,
    action: SCHEDULE_ACTIVITY_ACTIONS.REOPENED,
    performedBy: viewer,
    reason: text,
  });
  await notifyEvent('schedule.reopened', {
    users: [student.user?._id],
    actor: viewer._id,
    requestId: saved._id,
    note: text,
  });
  const catalogue = await offeringsFor(term, saved.entries, student);
  return presentDraft(viewer, student, term, saved, {
    ...catalogue,
    ...(await scheduleChecks(saved, student, catalogue)),
  });
}
