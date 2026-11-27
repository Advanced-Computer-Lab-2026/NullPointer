import AdvisingSchedule from '../models/AdvisingSchedule.js';
import CancellationRequest from '../models/CancellationRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import FinancialRecord from '../models/FinancialRecord.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import Student from '../models/Student.js';
import Wallet from '../models/Wallet.js';
import WalletTransaction from '../models/WalletTransaction.js';
import {
  ADVISING_SCHEDULE_STATUS,
  CANCELLATION_REQUEST_STATUS,
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  WALLET_TRANSACTION_TYPES,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { paginate } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { applySeatChanges, heldEntries } from './advisingSeats.js';
import { notifyEvent } from './notification.service.js';
import { getMySettlement } from './settlement.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
// The lists populate request -> term and student -> user, so both models must be registered.
import '../models/Term.js';
import '../models/User.js';

// REQ-102: an advising student asks to cancel an approved extra-hours request that is paid or deferred; the
// Coordinator or Administrator approves (refund or cancelled charge) or rejects it. Option two, chosen by the PM
// (docs/schema.md, decision 25): staff act only on a student's request, never on their own. Owner: Omar Ahmed.
// Workbook: "A paid amount is refunded to the student's wallet and cannot be refunded twice. An unpaid deferred charge
// is removed from the next installment without crediting the wallet. In both cases, revoke the related extra hours and
// unapplied schedule additions and retain the reversal history."
// - Asking (student): one CancellationRequest, pending, with the student's reason; only one may wait per request. The
//   student may withdraw it while it waits, and ask again after a rejection or a withdrawal. The Coordinators are told.
// - Approving (staff), in ONE transaction: the request is claimed (pending -> approved, so two staff members or a
//   withdrawal at the same moment cannot both win), then the settlement is reversed as below. Any failure rolls it all
//   back, so a request is never approved without its reversal.
//   - Paid: wallet credit, one WalletTransaction, the record becomes `refunded` with its reversal, the request's
//     settlement becomes `refunded`. Only a `paid` record can be refunded, so it can never be refunded twice.
//   - Deferred: the record becomes `cancelled` with its reversal (so no installment includes it any more) and the
//     request's settlement becomes `cancelled`. The wallet is not touched.
//   - Both: a refunded or cancelled request no longer holds its hours (ACTIVE in extraHours.service.js,
//     isActiveRequest in bachelorTerm.js), and its courses are removed from the term's advising schedule while that
//     schedule is not processed (draft or ready for review): their slots give their seats back (REQ-076) and the
//     student's pending slot-change requests for them are closed. A processed schedule is applied and left as it is.
//     The request's history and the record's reversal keep the reason.
// - Rejecting (staff): the request becomes rejected with the staff note; nothing else changes. The student is told.

const { APPROVED } = EXTRA_HOURS_DECISION;
const { PAID, DEFERRED_TO_NEXT_INSTALLMENT, REFUNDED, CANCELLED } = SETTLEMENT_STATUS;
const { PENDING } = CANCELLATION_REQUEST_STATUS;

// Settlement statuses a student may ask to cancel.
export const REVERSIBLE_STATUSES = [PAID, DEFERRED_TO_NEXT_INSTALLMENT];

// What approving a cancellation does, by the request's settlement status.
export const REVERSAL_ACTIONS = Object.freeze({ REFUND: 'refund', CANCEL_CHARGE: 'cancel_charge' });

// A schedule that is not processed yet still has "unapplied schedule additions".
const UNAPPLIED_SCHEDULE = [
  ADVISING_SCHEDULE_STATUS.DRAFT,
  ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
];

const CHANGED = 'This request changed meanwhile. Reload it to see where it stands';
const NOT_FOUND = 'This cancellation request was not found';
const SLOT_CHANGE_CLOSED_NOTE =
  'Closed: the course was removed from the schedule after its extra-hours payment was refunded or cancelled.';

const idOf = (value) => String(value?._id ?? value ?? '');
const termName = (term) => (term?.season ? `${term.season} ${term.academicYear}` : 'extra hours');
const termView = (term) =>
  term?.season ? { academicYear: term.academicYear, season: term.season } : null;
const studentView = (student) =>
  student
    ? {
        id: idOf(student._id),
        fullName: student.user?.fullName ?? null,
        studentId: student.studentId ?? null,
      }
    : null;
const settlementView = (request) => ({
  status: request?.settlement?.status ?? null,
  option: request?.settlement?.option ?? null,
  method: request?.settlement?.method ?? null,
});

export const actionFor = (status) => {
  if (status === PAID) return REVERSAL_ACTIONS.REFUND;
  if (status === DEFERRED_TO_NEXT_INSTALLMENT) return REVERSAL_ACTIONS.CANCEL_CHARGE;
  return null;
};

// The 409 message when the request's settlement cannot be cancelled (already reversed, or not settled).
function notReversible(status) {
  if (status === REFUNDED) return 'This payment was already refunded. It cannot be refunded twice';
  if (status === CANCELLED) return 'This deferred charge was already cancelled';
  return (
    'Only a paid or deferred request can be cancelled ' +
    `(this one is ${String(status ?? 'not settled').replace(/_/g, ' ')})`
  );
}

// The courses of the request that are in the term's advising schedule, by their code as the schedule stores it.
function scheduledCoursesOf(request, schedule) {
  const requested = new Set((request.courses ?? []).map((c) => codeKey(c.courseCode)));
  const codes = (schedule?.entries ?? [])
    .map((entry) => entry.courseCode)
    .filter((code) => requested.has(codeKey(code)));
  return [...new Set(codes)];
}

// What a reversal does (or did) to the term's advising schedule: { status, applied, courses }. `courses` are the
// request's courses in the schedule: they are removed while the schedule is not processed (applied = false).
function scheduleView(request, schedule) {
  if (!schedule) return null;
  return {
    status: schedule.status,
    applied: !UNAPPLIED_SCHEDULE.includes(schedule.status),
    courses: scheduledCoursesOf(request, schedule),
  };
}

const recordView = (record) =>
  record
    ? {
        id: idOf(record._id),
        status: record.status,
        option: record.option,
        method: record.method ?? null,
        amount: record.amount,
        transactionRef: record.transactionRef ?? null,
        deferredChargeRef: record.deferredChargeRef ?? null,
        installment: record.installment?.label
          ? { label: record.installment.label, dueDate: record.installment.dueDate }
          : null,
        paidAt: record.paidAt ?? null,
        createdAt: record.createdAt ?? null,
        reversal: record.reversal
          ? {
              at: record.reversal.at,
              reason: record.reversal.reason,
              by: record.reversal.by?.fullName ?? null,
              walletTransaction: record.reversal.walletTransaction
                ? idOf(record.reversal.walletTransaction)
                : null,
            }
          : null,
      }
    : null;

const STUDENT_POPULATE = {
  path: 'student',
  select: 'studentId user',
  populate: { path: 'user', select: 'fullName' },
};
const TERM_POPULATE = { path: 'term', select: 'academicYear season' };

// The paid record becomes refunded and the wallet is credited, inside the caller's transaction. The record is claimed
// FIRST, conditional on `paid` with no reversal yet: a second refund at the same moment finds nothing and stops before
// the wallet is touched, so "never twice" does not depend on the rollback alone. The credit's id is linked afterwards.
async function refundRecord(request, record, { by, at, reason, session }) {
  const claimed = await FinancialRecord.findOneAndUpdate(
    { _id: record._id, status: FINANCIAL_RECORD_STATUS.PAID, reversal: null },
    {
      $set: {
        status: FINANCIAL_RECORD_STATUS.REFUNDED,
        reversal: { by, at, reason, walletTransaction: null },
      },
    },
    { session, returnDocument: 'after' },
  ).lean();
  if (!claimed) return null;

  const wallet = await Wallet.findOneAndUpdate(
    { student: request.student },
    { $inc: { balance: record.amount } },
    { session, upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  const [credit] = await WalletTransaction.create(
    [
      {
        student: request.student,
        type: WALLET_TRANSACTION_TYPES.CREDIT,
        amount: record.amount,
        balanceAfter: wallet.balance,
        description: `Refund of extra hours payment, ${termName(request.term)}`,
        related: { kind: 'FinancialRecord', id: record._id },
      },
    ],
    { session },
  );
  await FinancialRecord.updateOne(
    { _id: record._id },
    { $set: { 'reversal.walletTransaction': credit._id } },
    { session },
  );
  return { ...claimed, reversal: { ...claimed.reversal, walletTransaction: credit._id } };
}

// The deferred charge is cancelled, so no installment includes it any more. The wallet is not touched.
const cancelCharge = (record, { by, at, reason, session }) =>
  FinancialRecord.findOneAndUpdate(
    { _id: record._id, status: FINANCIAL_RECORD_STATUS.DEFERRED, reversal: null },
    { $set: { status: FINANCIAL_RECORD_STATUS.CANCELLED, reversal: { by, at, reason } } },
    { session, returnDocument: 'after' },
  ).lean();

// Removes the request's courses from the term's advising schedule while it is not processed. Returns the removed codes.
// Like an approved mandatory-course removal (mandatoryRemovalReview.service.js), in the same transaction:
// - the removed slots give their seats back (REQ-076/078; a schedule saved before REQ-076 holds none: heldEntries);
// - the courses also leave `addedCourses`, so the draft no longer lists them as "added, pick its slots";
// - on a Ready for Student Review schedule, the student's pending slot-change requests for those courses are closed as
//   withdrawn: they would point at entries that no longer exist.
async function removeUnappliedCourses(request, by, session, at) {
  const schedule = await AdvisingSchedule.findOne(
    { student: request.student, term: idOf(request.term), status: { $in: UNAPPLIED_SCHEDULE } },
    'status entries addedCourses seatsHeld',
    { session },
  ).lean();
  if (!schedule) return [];

  const requested = new Set((request.courses ?? []).map((c) => codeKey(c.courseCode)));
  const entryCodes = scheduledCoursesOf(request, schedule);
  const addedCodes = [
    ...new Set((schedule.addedCourses ?? []).filter((code) => requested.has(codeKey(code)))),
  ];
  if (!entryCodes.length && !addedCodes.length) return [];

  const released = heldEntries(schedule).filter((entry) => entryCodes.includes(entry.courseCode));
  await applySeatChanges({ added: [], removed: released }, (entry) => entry.courseCode, session);

  const pull = {};
  if (entryCodes.length) pull.entries = { courseCode: { $in: entryCodes } };
  if (addedCodes.length) pull.addedCourses = { $in: addedCodes };
  const updated = await AdvisingSchedule.updateOne(
    { _id: schedule._id, status: schedule.status },
    { $pull: pull, $set: { updatedBy: by } },
    { session },
  );
  if (updated.modifiedCount !== 1) throw ApiError.conflict(CHANGED);

  if (schedule.status === ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW && entryCodes.length) {
    await SlotChangeRequest.updateMany(
      {
        advisingSchedule: schedule._id,
        status: SLOT_CHANGE_STATUS.PENDING,
        courseCode: { $in: entryCodes },
      },
      {
        $set: { status: SLOT_CHANGE_STATUS.WITHDRAWN },
        $push: {
          history: { status: SLOT_CHANGE_STATUS.WITHDRAWN, by, at, note: SLOT_CHANGE_CLOSED_NOTE },
        },
      },
      { session },
    );
  }
  return [...new Set([...entryCodes, ...addedCodes])];
}

// The settlement of one extra-hours request reversed inside the caller's transaction: the record is refunded or
// cancelled, the request's settlement follows with a history entry, and the unapplied schedule courses are removed.
async function reverseSettlement(requestId, { by, at, reason, historyNote, session }) {
  const request = await ExtraHoursRequest.findOne({ _id: requestId, status: APPROVED }, null, {
    session,
  })
    .populate(TERM_POPULATE)
    .lean();
  if (!request) throw ApiError.conflict('This extra-hours request is no longer approved');
  const current = request.settlement?.status;
  const action = actionFor(current);
  if (!action) throw ApiError.conflict(notReversible(current));

  const record = request.settlement?.financialRecord
    ? await FinancialRecord.findOne(
        { _id: request.settlement.financialRecord, request: request._id },
        null,
        { session },
      ).lean()
    : null;
  if (!record) {
    throw ApiError.conflict('The payment or deferred charge of this request was not found');
  }

  const refunding = action === REVERSAL_ACTIONS.REFUND;
  const reversed = refunding
    ? await refundRecord(request, record, { by, at, reason, session })
    : await cancelCharge(record, { by, at, reason, session });
  if (!reversed) throw ApiError.conflict(notReversible(refunding ? REFUNDED : CANCELLED));

  const next = refunding ? REFUNDED : CANCELLED;
  const saved = await ExtraHoursRequest.findOneAndUpdate(
    { _id: request._id, status: APPROVED, 'settlement.status': current },
    {
      $set: { 'settlement.status': next },
      $push: { history: { status: next, by, at, note: historyNote } },
    },
    { session, returnDocument: 'after' },
  ).lean();
  if (!saved) throw ApiError.conflict(CHANGED);

  const removedCourses = await removeUnappliedCourses(request, by, session, at);
  return { request, record: reversed, refunding, removedCourses };
}

// After a save, outside any transaction (AGENTS.md): a failure is logged and never turns the reply into an error,
// because the change is already saved.
async function afterSave(label, task) {
  try {
    await task();
  } catch (err) {
    console.error(`cancellation request: could not ${label}`, err);
  }
}

// The user id of a student, for a notification.
const userOf = async (studentId) => (await Student.findById(studentId, 'user').lean())?.user;

// ---------------------------------------------------------------------------------------------------------------
// The advising student (routes under /api/my-extra-hours)
// ---------------------------------------------------------------------------------------------------------------

const findOwnStudent = async (userId) => {
  const student = await Student.findOne({ user: userId })
    .select('_id user studentId')
    .populate({ path: 'user', select: 'fullName' })
    .lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
};

// POST /api/my-extra-hours/requests/:id/cancellation { reason }: asks to cancel a paid or deferred request. Replies
// like GET /requests/:id. 409 when it is not paid or deferred, or when a request already waits for a decision.
export async function requestCancellation(userId, requestId, { reason }) {
  const student = await findOwnStudent(userId);
  const request = await ExtraHoursRequest.findOne(
    { _id: requestId, student: student._id, status: APPROVED },
    'settlement',
  ).lean();
  if (!request) throw ApiError.notFound('This approved extra-hours request was not found');
  const action = actionFor(request.settlement?.status);
  if (!action) throw ApiError.conflict(notReversible(request.settlement?.status));

  const record = request.settlement?.financialRecord
    ? await FinancialRecord.findOne(
        { _id: request.settlement.financialRecord, request: request._id, reversal: null },
        '_id amount',
      ).lean()
    : null;
  if (!record) {
    throw ApiError.conflict('The payment or deferred charge of this request was not found');
  }

  const at = new Date();
  try {
    await CancellationRequest.create({
      student: student._id,
      request: request._id,
      financialRecord: record._id,
      reason,
      requestedBy: userId,
      history: [{ action: 'requested', by: userId, at, note: reason }],
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw ApiError.conflict(
        'You already asked to cancel this request. Wait for the decision or withdraw it first',
      );
    }
    throw err;
  }

  await afterSave('tell the Coordinators', () =>
    notifyEvent('reversal.requested', {
      actor: userId,
      requestId: record._id,
      studentName: student.user?.fullName,
      refund: action === REVERSAL_ACTIONS.REFUND,
      note: reason,
    }),
  );
  return getMySettlement(userId, requestId);
}

// POST /api/my-extra-hours/requests/:id/cancellation/withdraw: withdraws the student's pending cancellation request.
// Replies like GET /requests/:id. 409 when none is pending (it may have been decided meanwhile).
export async function withdrawCancellation(userId, requestId) {
  const student = await findOwnStudent(userId);
  const at = new Date();
  const saved = await CancellationRequest.findOneAndUpdate(
    { request: requestId, student: student._id, status: PENDING },
    {
      $set: { status: CANCELLATION_REQUEST_STATUS.WITHDRAWN, decidedAt: at },
      $push: { history: { action: CANCELLATION_REQUEST_STATUS.WITHDRAWN, by: userId, at } },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!saved) {
    throw ApiError.conflict(
      'There is no waiting cancellation request to withdraw. It may have been decided already; reload the page',
    );
  }
  return getMySettlement(userId, requestId);
}

// ---------------------------------------------------------------------------------------------------------------
// The Coordinator and the Administrator (routes under /api/extra-hours-reversals)
// ---------------------------------------------------------------------------------------------------------------

const REQUEST_POPULATE = {
  path: 'request',
  select: 'term courses totalHours totalCost bachelorProject decidedAt settlement',
  populate: TERM_POPULATE,
};

// The details page also names each course (from the catalogue); the list keeps the codes only.
const REQUEST_DETAILS_POPULATE = {
  ...REQUEST_POPULATE,
  populate: [TERM_POPULATE, { path: 'courses.course', select: 'name' }],
};

// GET /api/extra-hours-reversals?page=&limit=&status=&studentId=: the students' cancellation requests, newest first.
// `status` narrows to one status; `studentId` matches the start of a student ID ("64-1" finds 64-10001).
export async function listCancellationRequests({ status, studentId }, { page, limit }) {
  const filter = status ? { status } : {};
  const search = studentId?.trim();
  if (search) {
    const students = await Student.find(
      { studentId: { $regex: `^${escapeRegex(search)}` } },
      '_id',
    ).lean();
    filter.student = { $in: students.map((s) => s._id) };
  }
  const { items, meta } = await paginate(CancellationRequest, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
    select: 'student request status reason createdAt decidedAt',
    populate: [STUDENT_POPULATE, REQUEST_POPULATE],
  });
  return {
    items: items.map((item) => ({
      id: idOf(item._id),
      status: item.status,
      reason: item.reason,
      createdAt: item.createdAt,
      decidedAt: item.decidedAt ?? null,
      student: studentView(item.student),
      term: termView(item.request?.term),
      courseCodes: (item.request?.courses ?? []).map((c) => c.courseCode),
      totalHours: item.request?.totalHours ?? null,
      totalCost: item.request?.totalCost ?? null,
      settlement: settlementView(item.request),
      action: actionFor(item.request?.settlement?.status),
    })),
    meta,
  };
}

// GET /api/extra-hours-reversals/:id: one cancellation request with the student's reason, the decision, the
// extra-hours request, the record that settled it (with its reversal once approved) and what approving does to the
// term's advising schedule.
export async function getCancellationRequest(id) {
  const item = await CancellationRequest.findById(id)
    .populate([
      STUDENT_POPULATE,
      REQUEST_DETAILS_POPULATE,
      { path: 'decidedBy', select: 'fullName' },
      { path: 'history.by', select: 'fullName' },
    ])
    .lean();
  if (!item) throw ApiError.notFound(NOT_FOUND);

  const request = item.request;
  const [record, schedule] = await Promise.all([
    FinancialRecord.findOne({ _id: item.financialRecord })
      .populate({ path: 'reversal.by', select: 'fullName' })
      .lean(),
    request
      ? AdvisingSchedule.findOne(
          { student: idOf(item.student), term: idOf(request.term) },
          'status entries.courseCode',
        ).lean()
      : null,
  ]);

  const action = actionFor(request?.settlement?.status);
  return {
    id: idOf(item._id),
    status: item.status,
    reason: item.reason,
    createdAt: item.createdAt,
    decidedBy: item.decidedBy?.fullName ?? null,
    decidedAt: item.decidedAt ?? null,
    decisionNote: item.decisionNote ?? null,
    history: (item.history ?? []).map((step) => ({
      action: step.action,
      by: step.by?.fullName ?? null,
      at: step.at,
      note: step.note ?? null,
    })),
    student: studentView(item.student),
    request: request
      ? {
          id: idOf(request._id),
          term: termView(request.term),
          courses: (request.courses ?? []).map((c) => ({
            courseCode: c.courseCode,
            courseName: c.course?.name ?? null,
            hours: c.hours,
            isRepeat: Boolean(c.isRepeat),
            subtotal: c.subtotal,
          })),
          totalHours: request.totalHours,
          totalCost: request.totalCost,
          bachelorProject: Boolean(request.bachelorProject),
          decidedAt: request.decidedAt ?? null,
          settlement: settlementView(request),
        }
      : null,
    record: recordView(record),
    schedule: request ? scheduleView(request, schedule) : null,
    action,
    canDecide: item.status === PENDING && Boolean(action && record && !record.reversal),
  };
}

// The 409 when a cancellation request is no longer pending (or 404 when it does not exist).
async function notPending(id) {
  const current = await CancellationRequest.findById(id, 'status').lean();
  if (!current) return ApiError.notFound(NOT_FOUND);
  return ApiError.conflict(`This cancellation request was already ${current.status}`);
}

// The history note of the extra-hours request: why it was cancelled, and the staff note if any.
const historyNoteOf = (reason, note) =>
  `Cancelled at the student's request: ${reason}${note ? ` Staff note: ${note}` : ''}`;

// POST /api/extra-hours-reversals/:id/approve { note? }: approves a pending request and reverses the settlement, in
// one transaction (see the top of this file). Then the workflow status and the student's notification
// (payment.refunded or payment.deferralCancelled). Replies like GET /:id plus removedCourses.
export async function approveCancellation(viewer, id, { note } = {}) {
  const at = new Date();
  const by = viewer._id;
  const staffNote = note?.trim() || undefined;

  const result = await runInTransaction(async (session) => {
    const claimed = await CancellationRequest.findOneAndUpdate(
      { _id: id, status: PENDING },
      {
        $set: {
          status: CANCELLATION_REQUEST_STATUS.APPROVED,
          decidedBy: by,
          decidedAt: at,
          decisionNote: staffNote,
        },
        $push: {
          history: { action: CANCELLATION_REQUEST_STATUS.APPROVED, by, at, note: staffNote },
        },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!claimed) throw await notPending(id);

    const reversal = await reverseSettlement(claimed.request, {
      by,
      at,
      reason: claimed.reason,
      historyNote: historyNoteOf(claimed.reason, staffNote),
      session,
    });
    return { claimed, ...reversal };
  });

  await afterSave('update the workflow status', () =>
    recomputeWorkflowState(result.request.student),
  );
  await afterSave('tell the student', async () => {
    const user = await userOf(result.request.student);
    if (!user) return;
    await notifyEvent(result.refunding ? 'payment.refunded' : 'payment.deferralCancelled', {
      users: [user],
      actor: by,
      requestId: result.record._id,
      amount: result.record.amount,
      note: staffNote,
    });
  });

  return { ...(await getCancellationRequest(id)), removedCourses: result.removedCourses };
}

// POST /api/extra-hours-reversals/:id/reject { note }: rejects a pending request with a note; the payment or the
// deferred charge stays as it is. The student is told. Replies like GET /:id.
export async function rejectCancellation(viewer, id, { note }) {
  const at = new Date();
  const saved = await CancellationRequest.findOneAndUpdate(
    { _id: id, status: PENDING },
    {
      $set: {
        status: CANCELLATION_REQUEST_STATUS.REJECTED,
        decidedBy: viewer._id,
        decidedAt: at,
        decisionNote: note,
      },
      $push: {
        history: { action: CANCELLATION_REQUEST_STATUS.REJECTED, by: viewer._id, at, note },
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!saved) throw await notPending(id);

  await afterSave('tell the student', async () => {
    const user = await userOf(saved.student);
    if (!user) return;
    await notifyEvent('reversal.rejected', {
      users: [user],
      actor: viewer._id,
      requestId: saved.financialRecord,
      note,
    });
  });
  return getCancellationRequest(id);
}
