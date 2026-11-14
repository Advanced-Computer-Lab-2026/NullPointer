import AcademicRecord from '../models/AcademicRecord.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Course from '../models/Course.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { CODE_COLLATION, codeKey } from '../utils/courseCode.js';
import { runInTransaction } from '../utils/transaction.js';
import {
  ADVISING_SCHEDULE_STATUS,
  MANDATORY_REMOVAL_DEFERRAL_HOURS,
  MANDATORY_REMOVAL_STATUS,
  ROLES,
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

// REQ-069: take the course out of the student's schedule of that term, if it is not processed yet.
// Draft and ready-for-review schedules are unprocessed; a processed schedule is final and is left as it is.
// `updatedAt` changes, so an editor that has the draft open is told to reload it when it saves.
function removeFromUnprocessedSchedule(request, viewer, session) {
  const code = codeKey(request.courseCode);
  return AdvisingSchedule.updateOne(
    {
      student: request.student,
      term: request.term,
      status: { $in: [ADVISING_SCHEDULE_STATUS.DRAFT, ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW] },
    },
    [
      {
        $set: {
          mandatoryCourses: {
            $filter: {
              input: { $ifNull: ['$mandatoryCourses', []] },
              as: 'chosen',
              cond: { $ne: [{ $toLower: '$$chosen' }, { $literal: code }] },
            },
          },
          entries: {
            $filter: {
              input: { $ifNull: ['$entries', []] },
              as: 'entry',
              cond: { $ne: [{ $toLower: '$$entry.courseCode' }, { $literal: code }] },
            },
          },
          updatedBy: viewer._id,
          updatedAt: '$$NOW',
        },
      },
    ],
    // Mongoose 9 needs updatePipeline for an update written as a pipeline; updatedAt is set in the pipeline itself
    { session, timestamps: false, updatePipeline: true },
  );
}

// POST (REQ-069): { decision: 'approved' | 'rejected', note }. Only a pending request can be decided, and only once.
export async function decideRemovalRequest(viewer, id, { decision, note }) {
  onlyCoordinator(viewer);
  const decidedAt = new Date();

  // One transaction: the request and the schedule change together or not at all
  const saved = await runInTransaction(async (session) => {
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

    if (decision === APPROVED) await removeFromUnprocessedSchedule(updated, viewer, session);
    return updated;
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

  return getRemovalRequest(viewer, id);
}
