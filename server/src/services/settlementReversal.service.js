import AdvisingSchedule from '../models/AdvisingSchedule.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import FinancialRecord from '../models/FinancialRecord.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import Student from '../models/Student.js';
import Wallet from '../models/Wallet.js';
import WalletTransaction from '../models/WalletTransaction.js';
import {
  ADVISING_SCHEDULE_STATUS,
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
import { recomputeWorkflowState } from './workflowState.service.js';
// The list populates request -> term and student -> user, so both models must be registered.
import '../models/Term.js';
import '../models/User.js';

// REQ-102: the Coordinator or Administrator reverses the settlement of an approved extra-hours request that was
// cancelled outside the app (decided with the user: the student asks the university, the staff member records the
// reason here; students have no refund button). Owner: Omar Ahmed. Workbook: "A paid amount is refunded to the
// student's wallet and cannot be refunded twice. An unpaid deferred charge is removed from the next installment without
// crediting the wallet. In both cases, revoke the related extra hours and unapplied schedule additions and retain the
// reversal history."
// - Paid: one transaction (schema.md decision 15, in reverse): wallet credit, one WalletTransaction, the record becomes
//   `refunded` with its reversal, the request's settlement becomes `refunded`. Only a `paid` record can be refunded,
//   so it can never be refunded twice.
// - Deferred: the record becomes `cancelled` with its reversal (so no installment includes it any more) and the
//   request's settlement becomes `cancelled`. The wallet is not touched.
// - Both: a refunded or cancelled request no longer holds its hours (ACTIVE in extraHours.service.js, isActiveRequest
//   in bachelorTerm.js), and its courses are removed from the term's advising schedule while that schedule is not
//   processed (draft or ready for review): their slots give their seats back (REQ-076) and the student's pending
//   slot-change requests for them are closed. A processed schedule is applied and left as it is. The request's history and the record's reversal keep the reason.

const { APPROVED } = EXTRA_HOURS_DECISION;
const { PAID, DEFERRED_TO_NEXT_INSTALLMENT, REFUNDED, CANCELLED } = SETTLEMENT_STATUS;

// Settlement statuses the reversal pages list: the ones that can be reversed, then the reversed ones.
export const REVERSIBLE_STATUSES = [PAID, DEFERRED_TO_NEXT_INSTALLMENT];
export const REVERSED_STATUSES = [REFUNDED, CANCELLED];
export const LISTED_STATUSES = [...REVERSIBLE_STATUSES, ...REVERSED_STATUSES];

// The action the details page offers for each reversible settlement status.
export const REVERSAL_ACTIONS = Object.freeze({ REFUND: 'refund', CANCEL_CHARGE: 'cancel_charge' });

// A schedule that is not processed yet still has "unapplied schedule additions".
const UNAPPLIED_SCHEDULE = [
  ADVISING_SCHEDULE_STATUS.DRAFT,
  ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
];

const CHANGED = 'This request changed meanwhile. Reload it to see where it stands';
const NOT_FOUND = 'This paid or deferred extra-hours request was not found';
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

const actionFor = (status) => {
  if (status === PAID) return REVERSAL_ACTIONS.REFUND;
  if (status === DEFERRED_TO_NEXT_INSTALLMENT) return REVERSAL_ACTIONS.CANCEL_CHARGE;
  return null;
};

// The 409 message when the request cannot be reversed (already reversed, or not settled).
function notReversible(status) {
  if (status === REFUNDED) return 'This payment was already refunded. It cannot be refunded twice';
  if (status === CANCELLED) return 'This deferred charge was already cancelled';
  return (
    'Only a paid or deferred request can be refunded or cancelled ' +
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

// GET /api/extra-hours-reversals?page=&limit=&status=&studentId=: approved requests that were paid or deferred (which
// can be reversed) or already refunded or cancelled, newest decision first. `status` narrows to one settlement status;
// `studentId` matches the start of a student ID ("64-1" finds 64-10001).
export async function listReversibleRequests({ status, studentId }, { page, limit }) {
  const filter = {
    status: APPROVED,
    'settlement.status': status ? status : { $in: LISTED_STATUSES },
  };
  const search = studentId?.trim();
  if (search) {
    const students = await Student.find(
      { studentId: { $regex: `^${escapeRegex(search)}` } },
      '_id',
    ).lean();
    filter.student = { $in: students.map((s) => s._id) };
  }
  const { items, meta } = await paginate(ExtraHoursRequest, filter, {
    page,
    limit,
    sort: { decidedAt: -1, createdAt: -1 },
    select: 'student term courses.courseCode totalHours totalCost decidedAt settlement updatedAt',
    populate: [STUDENT_POPULATE, TERM_POPULATE],
  });
  return {
    items: items.map((request) => ({
      id: idOf(request._id),
      student: studentView(request.student),
      term: termView(request.term),
      courseCodes: (request.courses ?? []).map((c) => c.courseCode),
      totalHours: request.totalHours,
      totalCost: request.totalCost,
      decidedAt: request.decidedAt ?? null,
      settlement: {
        status: request.settlement?.status ?? null,
        option: request.settlement?.option ?? null,
        method: request.settlement?.method ?? null,
      },
      action: actionFor(request.settlement?.status),
    })),
    meta,
  };
}

// GET /api/extra-hours-reversals/:id: one paid, deferred, refunded or cancelled request with the record that settled
// it, its reversal once reversed, and what a reversal does to the term's advising schedule.
export async function getReversibleRequest(id) {
  const request = await ExtraHoursRequest.findOne({
    _id: id,
    status: APPROVED,
    'settlement.status': { $in: LISTED_STATUSES },
  })
    .populate([STUDENT_POPULATE, TERM_POPULATE])
    .lean();
  if (!request) throw ApiError.notFound(NOT_FOUND);

  const [record, schedule] = await Promise.all([
    request.settlement?.financialRecord
      ? FinancialRecord.findOne({ _id: request.settlement.financialRecord, request: request._id })
          .populate({ path: 'reversal.by', select: 'fullName' })
          .lean()
      : null,
    AdvisingSchedule.findOne(
      { student: idOf(request.student), term: idOf(request.term) },
      'status entries.courseCode',
    ).lean(),
  ]);

  const action = actionFor(request.settlement?.status);
  return {
    id: idOf(request._id),
    student: studentView(request.student),
    term: termView(request.term),
    courses: (request.courses ?? []).map((c) => ({
      courseCode: c.courseCode,
      hours: c.hours,
      isRepeat: Boolean(c.isRepeat),
      subtotal: c.subtotal,
    })),
    totalHours: request.totalHours,
    totalCost: request.totalCost,
    bachelorProject: Boolean(request.bachelorProject),
    decidedAt: request.decidedAt ?? null,
    settlement: {
      status: request.settlement?.status ?? null,
      option: request.settlement?.option ?? null,
      method: request.settlement?.method ?? null,
    },
    record: recordView(record),
    schedule: scheduleView(request, schedule),
    action,
    canReverse: Boolean(action && record),
  };
}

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

// POST /api/extra-hours-reversals/:id/reverse { reason }: refunds a paid request to the wallet or cancels a deferred
// charge, in one transaction, then updates the student's workflow and notifies them (payment.refunded or
// payment.deferralCancelled, with the reason).
export async function reverseSettlement(viewer, id, { reason }) {
  const at = new Date();
  const by = viewer._id;

  const result = await runInTransaction(async (session) => {
    const request = await ExtraHoursRequest.findOne({ _id: id, status: APPROVED }, null, {
      session,
    })
      .populate(TERM_POPULATE)
      .lean();
    if (!request) throw ApiError.notFound(NOT_FOUND);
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
        $push: { history: { status: next, by, at, note: reason } },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!saved) throw ApiError.conflict(CHANGED);

    const removedCourses = await removeUnappliedCourses(request, by, session, at);
    return { request, record: reversed, refunding, removedCourses };
  });

  // After the save and outside the transaction (AGENTS.md): the workflow status and the student's notification, which
  // carries the reason as its note. The reversal is already saved, so a failure here is logged and never turns the
  // reply into an error (the staff member would retry and only get "already refunded").
  try {
    await recomputeWorkflowState(result.request.student);
  } catch (err) {
    console.error('settlement reversal: could not update the workflow status', err);
  }
  try {
    const owner = await Student.findById(result.request.student, 'user').lean();
    if (owner?.user) {
      await notifyEvent(result.refunding ? 'payment.refunded' : 'payment.deferralCancelled', {
        users: [owner.user],
        actor: by,
        requestId: result.record._id,
        amount: result.record.amount,
        note: reason,
      });
    }
  } catch (err) {
    console.error('settlement reversal: could not tell the student', err);
  }

  return {
    ...(await getReversibleRequest(id)),
    removedCourses: result.removedCourses,
  };
}
