import SwapRequest from '../models/SwapRequest.js';
import Schedule from '../models/Schedule.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import { SCHEDULE_STATUSES, SWAP_REQUEST_STATUS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { buildMeta, paginate } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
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
// then updates the student's status and notifies them. `filter` narrows the requests: { student } and/or { term }.
// Returns how many requests this call expired.
export async function expireIfDue(filter = {}, now = new Date()) {
  const { term: onlyTerm, ...rest } = filter;
  const dueTerms = await Term.find({ swapDeadline: { $lt: now } })
    .select('_id')
    .lean();
  // With { term }, only that term counts, and only when its deadline has passed.
  const dueIds = dueTerms
    .map((term) => term._id)
    .filter((id) => !onlyTerm || String(id) === String(onlyTerm));
  if (dueIds.length === 0) return 0;

  const due = await SwapRequest.find({
    ...rest,
    status: SWAP_REQUEST_STATUS.OPEN,
    term: { $in: dueIds },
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

// REQ-039 (workbook): a normal student withdraws their own open swap request. "A completed, withdrawn or expired
// request cannot be withdrawn." Overdue requests are marked expired first, so a request past its deadline cannot be
// withdrawn either. Another student's request answers 404, so requesters stay anonymous (REQ-036). The update is
// conditional on the request still being open, so a completion at the same moment either wins or loses cleanly.
export async function withdrawSwapRequest(user, requestId) {
  const student = await findStudentForUser(user._id);
  await expireIfDue({ student: student._id });

  const request = await SwapRequest.findById(requestId).select('student status').lean();
  if (!request || String(request.student) !== String(student._id)) {
    throw ApiError.notFound('Swap request not found');
  }
  if (request.status !== SWAP_REQUEST_STATUS.OPEN) {
    throw ApiError.conflict(`This swap request is ${request.status} and cannot be withdrawn`);
  }

  const result = await SwapRequest.updateOne(
    { _id: request._id, status: SWAP_REQUEST_STATUS.OPEN },
    {
      $set: { status: SWAP_REQUEST_STATUS.WITHDRAWN },
      $push: {
        history: { status: SWAP_REQUEST_STATUS.WITHDRAWN, by: user._id, at: new Date(), note: '' },
      },
    },
  );
  if (result.modifiedCount !== 1) {
    throw ApiError.conflict('This swap request is no longer open and cannot be withdrawn');
  }

  // The student did this themselves, so no notification; the status becomes "Swap Withdrawn" (swap.rule.js).
  await recomputeWorkflowState(student._id);
  return { _id: request._id, status: SWAP_REQUEST_STATUS.WITHDRAWN };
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

// REQ-036: what another student sees of one eligible request: the requester's current group with its complete
// schedule, the desired groups and when it was submitted. The requester's identity is never included.
function eligibleRequestView(request, requesterSchedule, group) {
  return {
    _id: request._id,
    desiredGroups: request.desiredGroups,
    courseCodes: request.courseCodes,
    createdAt: request.createdAt,
    requesterGroup: {
      groupNumber: requesterSchedule.groupNumber,
      major: group?.major ?? null,
      semester: group?.semester ?? null,
      sessions: group?.sessions ?? [],
    },
  };
}

// REQ-036 (workbook): a request is visible only when the viewer's current group is one of the requester's desired
// groups, both students have exactly the same registered course-code set and term, and both schedules are processed.
// Requesters are the students whose processed schedule in the term is on a group with exactly the viewer's courses
// (the REQ-034 destinations, which exclude the viewer's own group). Expired requests of the term are marked first.
export async function listEligibleSwapRequests(user, termId, { page, limit }) {
  const viewer = await findStudentForUser(user._id);
  await findTerm(termId);
  await expireIfDue({ term: termId });

  const schedule = await Schedule.findOne({ student: viewer._id, term: termId })
    .select('status groupNumber')
    .lean();
  if (!schedule) throw ApiError.notFound('You do not have a standard schedule in this term');
  if (schedule.status !== SCHEDULE_STATUSES.PROCESSED) {
    throw ApiError.conflict('Your schedule in this term is not processed yet');
  }

  const { currentGroup, destinations } = await getSwapDestinations(user._id, termId);
  const groupByTemplate = new Map(destinations.map((group) => [String(group.templateId), group]));
  const requesterSchedules = await Schedule.find({
    term: termId,
    status: SCHEDULE_STATUSES.PROCESSED,
    template: { $in: destinations.map((group) => group.templateId) },
  })
    .select('student template groupNumber')
    .lean();
  if (requesterSchedules.length === 0)
    return { items: [], meta: buildMeta({ page, limit, total: 0 }) };
  const scheduleByStudent = new Map(requesterSchedules.map((s) => [String(s.student), s]));

  const { items, meta } = await paginate(
    SwapRequest,
    {
      term: termId,
      status: SWAP_REQUEST_STATUS.OPEN,
      student: { $in: requesterSchedules.map((s) => s.student), $ne: viewer._id },
      desiredGroups: schedule.groupNumber,
      // Stored sorted, so an exact array match means the same course-code set.
      courseCodes: currentGroup.courseCodes,
    },
    { page, limit, sort: { createdAt: 1 }, select: 'student desiredGroups courseCodes createdAt' },
  );

  return {
    items: items.map((request) => {
      const requesterSchedule = scheduleByStudent.get(String(request.student));
      return eligibleRequestView(
        request,
        requesterSchedule,
        groupByTemplate.get(String(requesterSchedule.template)),
      );
    }),
    meta,
  };
}

const NO_LONGER_OPEN = 'This swap request is no longer open';
const CHANGED_MEANWHILE =
  'A schedule changed while the swap was being completed. Reload and try again';
const OWN_REQUEST_CLOSED_NOTE = 'Closed automatically because you completed another swap request';

// REQ-037 (workbook): a normal student completes an eligible open request and moves into the requester's current
// group. Immediately before completion it revalidates the deadline, the request status, desired-group membership, the
// exact subject match, the term and both processed schedules. Then, in one transaction, it exchanges the two students'
// groups and templates (every lecture, tutorial and lab slot comes from the template) and marks the request completed.
// Every write is conditional, so only the first valid completion succeeds and nothing is half applied. Seat counts do
// not change: each group loses one student and gains one (docs/schema.md, Schedule).
export async function completeSwapRequest(user, requestId) {
  const completer = await findStudentForUser(user._id);
  await expireIfDue({});

  const request = await SwapRequest.findById(requestId).lean();
  if (!request) throw ApiError.notFound('Swap request not found');
  if (request.status !== SWAP_REQUEST_STATUS.OPEN) throw ApiError.conflict(NO_LONGER_OPEN);
  if (String(request.student) === String(completer._id)) {
    throw ApiError.conflict('You cannot complete your own swap request');
  }
  const termId = request.term;
  await assertBeforeSwapDeadline(termId);

  // Both schedules of the request's term must exist and be processed.
  const [mine, theirs] = await Promise.all([
    Schedule.findOne({ student: completer._id, term: termId })
      .select('status groupNumber template')
      .lean(),
    Schedule.findOne({ student: request.student, term: termId })
      .select('status groupNumber template')
      .lean(),
  ]);
  if (!mine)
    throw ApiError.conflict('You do not have a standard schedule in the term of this request');
  if (
    mine.status !== SCHEDULE_STATUSES.PROCESSED ||
    theirs?.status !== SCHEDULE_STATUSES.PROCESSED
  ) {
    throw ApiError.conflict('Both schedules must be processed to complete a swap');
  }
  // Own rule: the request stays valid only while the requester is still in the group they asked to leave.
  if (theirs.groupNumber !== request.fromGroup) {
    throw ApiError.conflict("The requester's group changed after the request was submitted");
  }
  if (!request.desiredGroups.includes(mine.groupNumber)) {
    throw ApiError.conflict('Your group is not one of the groups this request asks for');
  }
  // Exact subject match: the requester's group is one of my destinations (same course set, another group) and the
  // course set stored on the request is still mine.
  const { currentGroup, destinations } = await getSwapDestinations(user._id, termId);
  const sameSubjects =
    destinations.some((group) => String(group.templateId) === String(theirs.template)) &&
    JSON.stringify(request.courseCodes) === JSON.stringify(currentGroup.courseCodes);
  if (!sameSubjects)
    throw ApiError.conflict('You and the requester do not have exactly the same courses');

  await assertBeforeSwapDeadline(termId);
  const now = new Date();
  let closedOwnRequest = false;
  await runInTransaction(async (session) => {
    // updatedAt is written as `now` here and on the closed own request below, so both carry the same time and the
    // workflow rule can show "Swap Completed" for the completer (it prefers completed on a tie).
    const claimed = await SwapRequest.updateOne(
      { _id: request._id, status: SWAP_REQUEST_STATUS.OPEN },
      {
        $set: {
          status: SWAP_REQUEST_STATUS.COMPLETED,
          completedBy: completer._id,
          completedAt: now,
          updatedAt: now,
        },
        $push: {
          history: { status: SWAP_REQUEST_STATUS.COMPLETED, by: user._id, at: now, note: '' },
        },
      },
      { session, timestamps: false },
    );
    if (claimed.modifiedCount !== 1) throw ApiError.conflict(NO_LONGER_OPEN);

    // Each schedule changes only if it is still exactly what was checked above.
    const moves = [
      [theirs, mine],
      [mine, theirs],
    ];
    for (const [from, to] of moves) {
      const moved = await Schedule.updateOne(
        { _id: from._id, template: from.template, groupNumber: from.groupNumber },
        { $set: { template: to.template, groupNumber: to.groupNumber } },
        { session },
      );
      if (moved.modifiedCount !== 1) throw ApiError.conflict(CHANGED_MEANWHILE);
    }
    await Student.updateOne(
      { _id: request.student },
      { $set: { groupNumber: mine.groupNumber } },
      { session },
    );
    await Student.updateOne(
      { _id: completer._id },
      { $set: { groupNumber: theirs.groupNumber } },
      { session },
    );

    // User decision: once a student takes someone else's request, their own open request in this term becomes
    // unavailable, because their group changed and it could never be completed. The status list has no "closed by the
    // system" value, so it is recorded as withdrawn, with a note in the history saying why.
    const closed = await SwapRequest.updateOne(
      { student: completer._id, term: termId, status: SWAP_REQUEST_STATUS.OPEN },
      {
        $set: { status: SWAP_REQUEST_STATUS.WITHDRAWN, updatedAt: now },
        $push: {
          history: {
            status: SWAP_REQUEST_STATUS.WITHDRAWN,
            by: user._id,
            at: now,
            note: OWN_REQUEST_CLOSED_NOTE,
          },
        },
      },
      { session, timestamps: false },
    );
    closedOwnRequest = closed.modifiedCount === 1;
  });

  // After the change is saved: both statuses are derived again, and the requester is told their new group.
  const requester = await Student.findById(request.student).select('_id user').lean();
  await recomputeWorkflowState(request.student);
  await recomputeWorkflowState(completer._id);
  if (requester) {
    await notifyEvent('swap.completed', {
      users: [requester.user],
      actor: user._id,
      requestId: request._id,
      newGroup: mine.groupNumber,
    });
  }
  return {
    _id: request._id,
    status: SWAP_REQUEST_STATUS.COMPLETED,
    newGroup: theirs.groupNumber,
    closedOwnRequest,
  };
}
