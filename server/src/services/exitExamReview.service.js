import ExitExamRequest from '../models/ExitExamRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { buildMeta } from '../utils/pagination.js';
import { EXIT_EXAM_STATUS, ROLES } from '../config/constants.js';
import { findApprovedExitExam } from './graduationPlan.service.js';
import { notifyStudent } from './notification.service.js';

// REQ-109: the Coordinator lists the exit exam requests the advisors sent (REQ-108) and approves or rejects each one
// with a response note. Any Coordinator can decide any request. The decision is final: a decided request never changes.
// Approving makes the request the student's approved exit exam, which REQ-103 and REQ-107 already read; rejecting
// changes nothing else. The Coordinator's decision is the check: whether the course "cannot be placed" and the student's
// graduation plan are not looked at. After the decision is saved the student is told (REQ-117, `exitExam.decided`), for
// an approval and for a rejection, with the Coordinator's note.

export const NOT_FOUND = 'Exit exam request not found';
export const ALREADY_DECIDED = 'This exit exam request was already decided';
export const STUDENT_ALREADY_APPROVED = 'This student already has an approved exit exam';

const NEWEST_FIRST = { createdAt: -1, _id: -1 };
const DUPLICATE_KEY = 11000; // MongoDB's error code when a unique index refuses a write

// The student (with the name of its user), the advisor who asked and the Coordinator who decided, for one list.
const populateRequest = (query) =>
  query
    .populate({
      path: 'student',
      select: 'studentId user',
      populate: { path: 'user', select: 'fullName' },
    })
    .populate('advisor', 'fullName')
    .populate('decidedBy', 'fullName');

const nameOf = (user) => (user ? { id: user._id, fullName: user.fullName ?? '' } : null);

function present(request) {
  return {
    id: request._id,
    status: request.status,
    courseCode: request.courseCode,
    reason: request.reason,
    responseNote: request.responseNote ?? '',
    decidedAt: request.decidedAt ?? null,
    decidedBy: nameOf(request.decidedBy),
    createdAt: request.createdAt,
    student: request.student
      ? {
          id: request.student._id,
          studentId: request.student.studentId,
          fullName: request.student.user?.fullName ?? '',
        }
      : null,
    advisor: nameOf(request.advisor),
  };
}

// GET (Coordinator): one page of requests, PENDING first and then the decided ones, newest first inside each group.
// `status` (pending, approved or rejected) shows only that group.
export async function listExitExamReviews(viewer, { status, page, limit }) {
  if (viewer.role !== ROLES.COORDINATOR) {
    throw ApiError.forbidden('Only a Coordinator can see the exit exam requests');
  }
  const skip = (page - 1) * limit;
  const read = (filter, from, count) =>
    populateRequest(ExitExamRequest.find(filter).sort(NEWEST_FIRST).skip(from).limit(count)).lean();

  // One group: a plain page.
  if (status) {
    const filter = { status };
    const [items, total] = await Promise.all([
      read(filter, skip, limit),
      ExitExamRequest.countDocuments(filter),
    ]);
    return { items: items.map(present), meta: buildMeta({ page, limit, total }) };
  }

  // Both groups: the pending ones fill the pages first, the decided ones follow, so a page can hold the end of one
  // group and the start of the other.
  const pending = { status: EXIT_EXAM_STATUS.PENDING };
  const decided = { status: { $ne: EXIT_EXAM_STATUS.PENDING } };
  const [pendingTotal, decidedTotal] = await Promise.all([
    ExitExamRequest.countDocuments(pending),
    ExitExamRequest.countDocuments(decided),
  ]);
  const pendingItems = skip < pendingTotal ? await read(pending, skip, limit) : [];
  const room = limit - pendingItems.length;
  const decidedItems =
    room > 0 && decidedTotal > 0 ? await read(decided, Math.max(0, skip - pendingTotal), room) : [];
  return {
    items: [...pendingItems, ...decidedItems].map(present),
    meta: buildMeta({ page, limit, total: pendingTotal + decidedTotal }),
  };
}

// PATCH (Coordinator): approve or reject one pending request, always with a response note.
export async function decideExitExamReview(viewer, requestId, { decision, responseNote }) {
  if (viewer.role !== ROLES.COORDINATOR) {
    throw ApiError.forbidden('Only a Coordinator can decide an exit exam request');
  }

  // 1. The request.
  const request = await ExitExamRequest.findById(requestId).lean();
  if (!request) throw ApiError.notFound(NOT_FOUND);

  // 2. A decided request can never be changed.
  if (request.status !== EXIT_EXAM_STATUS.PENDING) throw ApiError.conflict(ALREADY_DECIDED);

  // 3. A student has one approved exit exam, whoever asked for it and whichever course it is for. Rejecting is always
  // allowed, so the Coordinator can close a request that can no longer be approved.
  if (decision === EXIT_EXAM_STATUS.APPROVED && (await findApprovedExitExam(request.student))) {
    throw ApiError.conflict(STUDENT_ALREADY_APPROVED);
  }

  // The status is part of the filter: if the request was decided a moment ago, nothing is changed.
  const now = new Date();
  let decidedRequest;
  try {
    decidedRequest = await ExitExamRequest.findOneAndUpdate(
      { _id: request._id, status: EXIT_EXAM_STATUS.PENDING },
      {
        $set: { status: decision, decidedBy: viewer._id, decidedAt: now, responseNote },
        $push: { history: { status: decision, by: viewer._id, at: now, note: responseNote } },
      },
      { returnDocument: 'after' },
    );
  } catch (error) {
    // The unique index (one approved exit exam per student) refused it: another request of the student was approved a
    // moment ago, after the check above.
    if (error?.code === DUPLICATE_KEY) throw ApiError.conflict(STUDENT_ALREADY_APPROVED);
    throw error;
  }
  if (!decidedRequest) throw ApiError.conflict(ALREADY_DECIDED);

  await notifyStudent('exitExam.decided', request.student, {
    actor: viewer._id,
    requestId: request._id,
    decision,
    courseCode: request.courseCode,
    note: responseNote,
  });
  return decidedRequest;
}
