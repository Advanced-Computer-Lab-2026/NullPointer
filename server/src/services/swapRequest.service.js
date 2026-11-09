import SwapRequest from '../models/SwapRequest.js';
import Schedule from '../models/Schedule.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import { SCHEDULE_STATUSES, SWAP_REQUEST_STATUS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
import { getSwapDestinations } from './swapDestination.service.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';

// REQ-035: a normal student submits a whole-schedule swap request for one term by choosing one or more desired groups.
// The current group and complete schedule come from the student's processed schedule (they are never sent by the
// student). A request stays open until its term's swap deadline passes; after that expireIfDue() marks it expired
// before every read and every action (docs/schema.md, decision 13), so no scheduled job is needed.

const ALREADY_OPEN = 'You already have an open swap request. You can have only one at a time';
const EXPIRY_NOTE = 'The swap deadline passed';

// Formats a term as "YYYY/YYYY Season" for messages.
const termLabel = (term) => `${term.academicYear} ${term.season}`;

// True once the deadline has passed. A request made exactly at the deadline is still accepted.
export const isPastDeadline = (deadline, now = new Date()) =>
  now.getTime() > new Date(deadline).getTime();

// Finds the Student profile (id and user) of a logged-in user, or throws 404.
async function findStudentForUser(userId) {
  const student = await Student.findOne({ user: userId }).select('_id user').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
}

// Reads the term with its current swap deadline, or throws 404.
async function findTerm(termId) {
  const term = await Term.findById(termId).select('academicYear season swapDeadline').lean();
  if (!term) throw ApiError.notFound('Term not found');
  return term;
}

// Reads the stored swap deadline again and refuses once it has passed (the deadline may have been changed meanwhile).
async function assertBeforeSwapDeadline(termId) {
  const term = await findTerm(termId);
  if (isPastDeadline(term.swapDeadline)) {
    throw ApiError.forbidden(`The swap deadline for ${termLabel(term)} has passed`);
  }
  return term;
}

// Recomputes the student's derived workflow status, then tells them what happened (after the change is saved).
async function afterChange(student, eventKey, payload) {
  await recomputeWorkflowState(student._id);
  await notifyEvent(eventKey, { users: [student.user], ...payload });
}

// Decision 13: marks every open request whose term's swap deadline has passed as expired, appends the history entry,
// then updates the student's status and notifies them. `filter` narrows the requests (for example { student }).
// Returns how many requests this call expired.
export async function expireIfDue(filter = {}, now = new Date()) {
  const dueTerms = await Term.find({ swapDeadline: { $lt: now } })
    .select('_id')
    .lean();
  if (dueTerms.length === 0) return 0;

  const due = await SwapRequest.find({
    ...filter,
    status: SWAP_REQUEST_STATUS.OPEN,
    term: { $in: dueTerms.map((term) => term._id) },
  })
    .select('_id student')
    .lean();

  let expired = 0;
  for (const request of due) {
    // Conditional update: a request that was completed or withdrawn meanwhile is left alone.
    const result = await SwapRequest.updateOne(
      { _id: request._id, status: SWAP_REQUEST_STATUS.OPEN },
      {
        $set: { status: SWAP_REQUEST_STATUS.EXPIRED },
        $push: {
          history: { status: SWAP_REQUEST_STATUS.EXPIRED, by: null, at: now, note: EXPIRY_NOTE },
        },
      },
    );
    if (result.modifiedCount !== 1) continue;
    expired += 1;
    const student = await Student.findById(request.student).select('_id user').lean();
    if (student) await afterChange(student, 'swap.expired', { requestId: request._id });
  }
  return expired;
}

// REQ-038: one of the student's requests as they see it. `role` says whether they submitted it or completed it for
// another student (REQ-037). `currentGroup` is the student's group in that term now. The other student's identity is
// never included, and the history keeps only each status and when it happened.
function myRequestView(request, studentId, term, currentGroup) {
  return {
    _id: request._id,
    role: String(request.student) === String(studentId) ? 'requester' : 'completer',
    term: term
      ? { _id: term._id, academicYear: term.academicYear, season: term.season }
      : { _id: request.term },
    swapDeadline: term?.swapDeadline ?? null,
    fromGroup: request.fromGroup,
    desiredGroups: request.desiredGroups,
    courseCodes: request.courseCodes,
    status: request.status,
    createdAt: request.createdAt,
    completedAt: request.completedAt ?? null,
    currentGroup: currentGroup ?? null,
    history: (request.history ?? []).map((entry) => ({ status: entry.status, at: entry.at })),
  };
}

// REQ-038 (workbook): "view my submitted or completed whole-schedule swap requests, their group details and statuses.
// Statuses are Open, Completed, Withdrawn and Expired." The list holds the requests the student submitted (any status)
// and the ones they completed for another student, newest first. Overdue open requests are marked expired first
// (decision 13), so a request past its deadline shows as Expired.
export async function listMySwapRequests(userId, { page, limit }) {
  const student = await findStudentForUser(userId);
  await expireIfDue({ student: student._id });

  const { items, meta } = await paginate(
    SwapRequest,
    { $or: [{ student: student._id }, { completedBy: student._id }] },
    { page, limit, sort: { createdAt: -1 } },
  );

  const termIds = [...new Set(items.map((request) => String(request.term)))];
  const [terms, schedules] = await Promise.all([
    Term.find({ _id: { $in: termIds } })
      .select('academicYear season swapDeadline')
      .lean(),
    Schedule.find({ student: student._id, term: { $in: termIds } })
      .select('term groupNumber')
      .lean(),
  ]);
  const termById = new Map(terms.map((term) => [String(term._id), term]));
  const groupByTerm = new Map(schedules.map((s) => [String(s.term), s.groupNumber]));

  return {
    items: items.map((request) =>
      myRequestView(
        request,
        student._id,
        termById.get(String(request.term)),
        groupByTerm.get(String(request.term)),
      ),
    ),
    meta,
  };
}

// The response view of one request with its own term. The deadline is included so the page can say until when it
// stays open.
function requestView(request, term) {
  return {
    _id: request._id,
    term: term
      ? { _id: term._id, academicYear: term.academicYear, season: term.season }
      : { _id: request.term },
    swapDeadline: term?.swapDeadline ?? null,
    fromGroup: request.fromGroup,
    desiredGroups: request.desiredGroups,
    courseCodes: request.courseCodes,
    status: request.status,
    createdAt: request.createdAt,
  };
}

// REQ-035: what the submit form needs for a term: the term and its swap deadline, whether the deadline has passed,
// and the student's active (open) request, in any term, or null. A student may have only one active request, so an
// open request in another term also blocks the form. Expired requests are marked first.
export async function getCurrentSwapRequest(userId, termId) {
  const student = await findStudentForUser(userId);
  await expireIfDue({ student: student._id });
  const term = await findTerm(termId);
  const request = await SwapRequest.findOne({
    student: student._id,
    status: SWAP_REQUEST_STATUS.OPEN,
  }).lean();
  const requestTerm =
    request && String(request.term) !== String(term._id)
      ? await Term.findById(request.term).select('academicYear season swapDeadline').lean()
      : term;
  return {
    term: {
      _id: term._id,
      academicYear: term.academicYear,
      season: term.season,
      swapDeadline: term.swapDeadline,
    },
    deadlinePassed: isPastDeadline(term.swapDeadline),
    request: request ? requestView(request, requestTerm) : null,
  };
}

// REQ-035: submits a swap request. Checks, in order: the deadline, a processed schedule in the term, no active (open)
// request in any term, and that every desired group is an eligible destination (the REQ-034 rule). The deadline is
// read again immediately before saving. The unique index keeps one open request per student even under concurrency.
export async function createSwapRequest(user, { term: termId, desiredGroups }) {
  const student = await findStudentForUser(user._id);
  await expireIfDue({ student: student._id });
  await assertBeforeSwapDeadline(termId);

  const schedule = await Schedule.findOne({ student: student._id, term: termId })
    .select('status groupNumber')
    .lean();
  if (!schedule) throw ApiError.notFound('You do not have a standard schedule in this term');
  if (schedule.status !== SCHEDULE_STATUSES.PROCESSED) {
    throw ApiError.conflict('Your schedule in this term is not processed yet');
  }

  // Workbook REQ-035: "may have only one active swap request", in any term.
  const open = await SwapRequest.exists({ student: student._id, status: SWAP_REQUEST_STATUS.OPEN });
  if (open) throw ApiError.conflict(ALREADY_OPEN);

  // The same eligibility rule as the destinations page (REQ-034), so the form and the server always agree.
  const { currentGroup, destinations } = await getSwapDestinations(user._id, termId);
  const eligible = new Set(destinations.map((group) => group.groupNumber));
  const notEligible = desiredGroups.filter((group) => !eligible.has(group));
  if (notEligible.length > 0) {
    const list = notEligible.join(', ');
    const message =
      notEligible.length === 1
        ? `Group ${list} is not an eligible destination for your schedule`
        : `Groups ${list} are not eligible destinations for your schedule`;
    throw ApiError.badRequest('Choose only eligible destination groups', [
      { path: 'desiredGroups', message },
    ]);
  }

  const term = await assertBeforeSwapDeadline(termId);
  const sortedGroups = [...desiredGroups].sort((a, b) => a - b);
  const now = new Date();
  let request;
  try {
    request = await SwapRequest.create({
      student: student._id,
      term: termId,
      schedule: schedule._id,
      fromGroup: schedule.groupNumber,
      desiredGroups: sortedGroups,
      courseCodes: currentGroup.courseCodes,
      status: SWAP_REQUEST_STATUS.OPEN,
      history: [{ status: SWAP_REQUEST_STATUS.OPEN, by: user._id, at: now, note: '' }],
    });
  } catch (error) {
    // Another submission by the same student won the race (unique open index).
    if (error?.code === 11000) throw ApiError.conflict(ALREADY_OPEN);
    throw error;
  }

  await afterChange(student, 'swap.requested', {
    requestId: request._id,
    desiredGroups: sortedGroups.join(', '),
  });
  return requestView(request, term);
}
