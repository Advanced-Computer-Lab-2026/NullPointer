import AcademicRecord from '../models/AcademicRecord.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Course from '../models/Course.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { CODE_COLLATION, codeKey } from '../utils/courseCode.js';
import { runInTransaction } from '../utils/transaction.js';
import { applySeatChanges, heldEntries } from './advisingSeats.js';
import {
  ADVISING_SCHEDULE_STATUS,
  MANDATORY_REMOVAL_DEFERRAL_HOURS,
  MANDATORY_REMOVAL_STATUS,
  ROLES,
  SLOT_CHANGE_STATUS,
} from '../config/constants.js';
import { buildMandatoryCandidates } from './academicHistory.service.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';

// REQ-068: the Coordinator opens one mandatory-course removal request from the list and sees its details.
// REQ-069: the Coordinator approves or rejects a pending request and gives a response note.
//   Approval removes the course from the mandatory list and from any unprocessed draft schedule.
//   Rejection leaves the course mandatory.
// The advisor's request is REQ-064 (mandatoryRemoval.service.js); the list is REQ-065 to 067 (mandatoryRemovalList.service.js).

const { PENDING, APPROVED } = MANDATORY_REMOVAL_STATUS;
const idOf = (value) => String(value?._id ?? value ?? '');

const POPULATE = [
  {
    path: 'student',
    select: 'studentId user major currentSemester gpa completedHours',
    populate: { path: 'user', select: 'fullName email' },
  },
  { path: 'term', select: 'academicYear season' },
  { path: 'requestedBy', select: 'fullName email' },
  { path: 'decidedBy', select: 'fullName email' },
  { path: 'history.by', select: 'fullName role' },
];

function onlyCoordinator(viewer) {
  if (viewer.role !== ROLES.COORDINATOR) {
    throw ApiError.forbidden('Only a Coordinator can see and decide the removal requests');
  }
}

// What the student's record says about the request, so the Coordinator can check the advisor's reason:
//  - completed hours (a deferral needs more than 157),
//  - how many courses the student failed and which sitting the course is on (a second makeup needs one or two failed courses).
// A failed course that an approved removal took out is still a failed course, so every failed course is counted.
async function checksFor(request) {
  const records = await AcademicRecord.find({ student: request.student._id })
    .populate('course', 'code name')
    .lean();
  const { courses } = buildMandatoryCandidates(request.student, records);
  const target = courses.find((course) => codeKey(course.courseCode) === codeKey(request.courseCode));
  return {
    completedHours: request.student.completedHours ?? 0,
    deferralHoursThreshold: MANDATORY_REMOVAL_DEFERRAL_HOURS,
    failedCourses: courses.filter((course) => course.reason === 'failed').length,
    courseReason: target?.reason ?? null, // failed or unattended
    courseSitting: target?.sitting ?? null, // regular, first_makeup or second_makeup
  };
}

function present(request, { courseName, checks }) {
  const student = request.student ?? {};
  return {
    id: idOf(request),
    status: request.status,
    reason: request.reason,
    note: request.note,
    decisionNote: request.decisionNote ?? null,
    courseCode: request.courseCode,
    courseName: courseName ?? null,
    student: {
      id: idOf(student),
      studentId: student.studentId ?? '',
      fullName: student.user?.fullName ?? '',
      email: student.user?.email ?? '',
      major: student.major ?? null,
      currentSemester: student.currentSemester ?? null,
    },
    advisor: request.requestedBy
      ? {
          id: idOf(request.requestedBy),
          fullName: request.requestedBy.fullName ?? '',
          email: request.requestedBy.email ?? '',
        }
      : null,
    term: request.term
      ? { id: idOf(request.term), label: `${request.term.season} ${request.term.academicYear}` }
      : null,
    createdAt: request.createdAt ?? null,
    decidedAt: request.decidedAt ?? null,
    decidedBy: request.decidedBy
      ? { id: idOf(request.decidedBy), fullName: request.decidedBy.fullName ?? '' }
      : null,
    history: (request.history ?? []).map((step) => ({
      action: step.action,
      at: step.at ?? null,
      note: step.note ?? null,
      by: step.by ? { fullName: step.by.fullName ?? '', role: step.by.role ?? null } : null,
    })),
    checks,
    canDecide: request.status === PENDING,
  };
}

// GET (REQ-068): one request with everything the Coordinator needs to decide it.
export async function getRemovalRequest(viewer, id) {
  onlyCoordinator(viewer);
  const request = await MandatoryRemovalRequest.findOne({ _id: id }).populate(POPULATE).lean();
  if (!request) throw ApiError.notFound('This removal request was not found');
  const [course, checks] = await Promise.all([
    Course.findOne({ code: request.courseCode }, 'name', { collation: CODE_COLLATION }).lean(),
    checksFor(request),
  ]);
  return present(request, { courseName: course?.name, checks });
}

const UNPROCESSED = [ADVISING_SCHEDULE_STATUS.DRAFT, ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW];
const SLOT_CHANGE_CLOSED_NOTE =
  'Closed: the course was removed from the schedule after the Coordinator approved its mandatory-course removal.';

// REQ-069: take the course out of the student's schedule of that term, if it is not processed yet.
// Draft and ready-for-review schedules are unprocessed; a processed schedule is final and is left as it is.
// The schedule is read first (in the transaction) so the exact stored spellings of the code are pulled with a plain
// $pull. `updatedAt` changes, so an editor that has the draft open is told to reload it when it saves.
// A ready-for-review schedule is one the student is looking at: their pending slot-change requests (REQ-040) for the
// removed course would point at entries that no longer exist, so they are closed as withdrawn, and the student is told.
// Returns what changed: { scheduleId, studentSees, closedSlotChanges }, or null when nothing changed.
async function removeFromUnprocessedSchedule(request, viewer, session, at) {
  const code = codeKey(request.courseCode);
  const schedule = await AdvisingSchedule.findOne(
    { student: request.student, term: request.term, status: { $in: UNPROCESSED } },
    'status mandatoryCourses entries seatsHeld',
    { session },
  ).lean();
  if (!schedule) return null;

  const matches = (value) => codeKey(value) === code;
  const chosenCodes = [...new Set((schedule.mandatoryCourses ?? []).filter(matches))];
  const entryCodes = [...new Set((schedule.entries ?? []).map((entry) => entry.courseCode).filter(matches))];
  if (!chosenCodes.length && !entryCodes.length) return null;

  const pull = {};
  if (chosenCodes.length) pull.mandatoryCourses = { $in: chosenCodes };
  if (entryCodes.length) pull.entries = { courseCode: { $in: entryCodes } };
  // REQ-076/078: the removed slots give their seats back, in this same transaction (never below 0). A schedule saved
  // before REQ-076 holds none (heldEntries).
  const released = heldEntries(schedule).filter((entry) => matches(entry.courseCode));
  await applySeatChanges({ added: [], removed: released }, () => request.courseCode, session);
  const updated = await AdvisingSchedule.updateOne(
    { _id: schedule._id, status: schedule.status },
    { $pull: pull, $set: { updatedBy: viewer._id } },
    { session },
  );
  if (updated.modifiedCount !== 1) {
    throw ApiError.conflict("The student's schedule changed while this request was being decided. Try again");
  }

  const studentSees = schedule.status === ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW && entryCodes.length > 0;
  let closedSlotChanges = 0;
  if (studentSees) {
    const closed = await SlotChangeRequest.updateMany(
      { advisingSchedule: schedule._id, status: SLOT_CHANGE_STATUS.PENDING, courseCode: { $in: entryCodes } },
      {
        $set: { status: SLOT_CHANGE_STATUS.WITHDRAWN },
        $push: { history: { status: SLOT_CHANGE_STATUS.WITHDRAWN, by: viewer._id, at, note: SLOT_CHANGE_CLOSED_NOTE } },
      },
      { session },
    );
    closedSlotChanges = closed.modifiedCount ?? 0;
  }
  return { scheduleId: schedule._id, studentSees, closedSlotChanges };
}

// After the decision is saved: the student hears about a change to the schedule they are reviewing.
async function tellStudent(request, viewer, change) {
  if (!change?.studentSees) return;
  try {
    const student = await Student.findById(request.student, 'user').lean();
    if (!student?.user) return;
    await notifyEvent('mandatoryRemoval.scheduleChanged', {
      users: [student.user],
      actor: viewer._id,
      requestId: change.scheduleId,
      courseCode: request.courseCode,
      closedSlotChanges: change.closedSlotChanges,
    });
  } catch (err) {
    console.error('mandatory removal: could not tell the student', err);
  }
}

// POST (REQ-069): { decision: 'approved' | 'rejected', note }. Only a pending request can be decided, and only once.
export async function decideRemovalRequest(viewer, id, { decision, note }) {
  onlyCoordinator(viewer);
  const decidedAt = new Date();

  // One transaction: the request, the schedule and its slot-change requests change together or not at all
  const { saved, change } = await runInTransaction(async (session) => {
    const current = await MandatoryRemovalRequest.findOne({ _id: id }, null, { session }).lean();
    if (!current) throw ApiError.notFound('This removal request was not found');
    if (current.status !== PENDING) {
      throw ApiError.conflict(`This request was already ${current.status}. Only a pending request can be decided`);
    }

    // only while it is still pending, so two Coordinators cannot decide it at the same time
    const updated = await MandatoryRemovalRequest.findOneAndUpdate(
      { _id: id, status: PENDING },
      {
        $set: { status: decision, decidedBy: viewer._id, decidedAt, decisionNote: note },
        $push: { history: { action: decision, by: viewer._id, at: decidedAt, note } },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!updated) {
      throw ApiError.conflict('This request was decided meanwhile. Reload it to see what happened');
    }

    const scheduleChange =
      decision === APPROVED ? await removeFromUnprocessedSchedule(updated, viewer, session, decidedAt) : null;
    return { saved: updated, change: scheduleChange };
  });

  // After the change is saved: the student's status no longer waits for this request, and the advisor hears the decision.
  // Neither may undo the decision, so a failure of the status update is only logged.
  try {
    await recomputeWorkflowState(saved.student);
  } catch (err) {
    console.error('mandatory removal: could not update the workflow status', err);
  }
  await notifyEvent('mandatoryRemoval.decided', {
    users: [saved.requestedBy],
    actor: viewer._id,
    requestId: saved._id,
    decision,
    courseCode: saved.courseCode,
    note,
  });
  await tellStudent(saved, viewer, change);

  return getRemovalRequest(viewer, id);
}
