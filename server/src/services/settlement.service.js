import { randomUUID } from 'node:crypto';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import CancellationRequest from '../models/CancellationRequest.js';
import FinancialRecord from '../models/FinancialRecord.js';
import Student from '../models/Student.js';
import Wallet from '../models/Wallet.js';
import { isStripeConfigured } from '../config/env.js';
import {
  EXTRA_HOURS_DECISION,
  CANCELLATION_REQUEST_STATUS,
  FINANCIAL_RECORD_STATUS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  TERM_SEASONS,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';

// REQ-090 and REQ-092: an advising student chooses how to settle an approved extra-hours request (pay now or the next
// university installment) and confirms a deferral. Paying now is REQ-091 (payment.service.js). Owner: Omar Ahmed.

const { APPROVED } = EXTRA_HOURS_DECISION;
const { AWAITING_PAYMENT_CHOICE, DEFERRED_TO_NEXT_INSTALLMENT, PAID } = SETTLEMENT_STATUS;

// REQ-092 (confirmed by the Scrum Master): installments have fixed due dates per season and never depend on when a
// term starts, so the Term collection is not read. The installment is the season after the request's term, due on the
// date below (UTC, month is 0-based): Winter 1 Oct, Spring 1 Feb, Summer 1 Jun.
const INSTALLMENT_DUE = {
  Winter: { month: 9, day: 1 },
  Spring: { month: 1, day: 1 },
  Summer: { month: 5, day: 1 },
};

// "2026/2027" -> [2026, 2027]
const yearsOf = (academicYear) => String(academicYear).split('/').map(Number);

// The season and academic year that follow a term: Winter -> Spring -> Summer -> Winter of the next academic year.
export function followingTerm({ season, academicYear }) {
  const index = TERM_SEASONS.indexOf(season);
  if (index === -1) throw new TypeError(`Unknown season: ${season}`);
  if (index < TERM_SEASONS.length - 1) return { season: TERM_SEASONS[index + 1], academicYear };
  const [, second] = yearsOf(academicYear);
  return { season: TERM_SEASONS[0], academicYear: `${second}/${second + 1}` };
}

// The calendar year a season of an academic year falls in: Winter in the first year, Spring and Summer in the second.
const calendarYear = ({ season, academicYear }) => {
  const [first, second] = yearsOf(academicYear);
  return season === TERM_SEASONS[0] ? first : second;
};

// REQ-092: the installment a deferred charge is added to, for a request of `term`: { label, dueDate }.
export function nextInstallment(term) {
  const next = followingTerm(term);
  const year = calendarYear(next);
  const due = INSTALLMENT_DUE[next.season];
  return {
    label: `${next.season} ${year} installment`,
    dueDate: new Date(Date.UTC(year, due.month, due.day)),
  };
}

// Finds the Student profile of the logged-in user.
export async function findStudent(userId) {
  const student = await Student.findOne({ user: userId }).select('_id user').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
}

const idOf = (value) => String(value?._id ?? value ?? '');

// One approved request as the student sees it on the settlement pages: what was approved (REQ-088 details), where the
// settlement stands, and what the student may do now.
function present(request, extra = {}) {
  const settlement = request.settlement ?? {};
  const awaiting = settlement.status === AWAITING_PAYMENT_CHOICE;
  return {
    id: idOf(request._id),
    term: request.term?.season
      ? { academicYear: request.term.academicYear, season: request.term.season }
      : null,
    courses: (request.courses ?? []).map((c) => ({
      courseCode: c.courseCode,
      courseName: c.course?.name ?? null, // read from the catalogue (VIEW_POPULATE); null when not loaded
      hours: c.hours,
      isRepeat: Boolean(c.isRepeat),
      rate: c.rate,
      subtotal: c.subtotal,
    })),
    totalHours: request.totalHours,
    totalCost: request.totalCost,
    decidedAt: request.decidedAt ?? null,
    responseNote: request.responseNote ?? '',
    settlement: {
      status: settlement.status ?? null,
      option: settlement.option ?? null,
      method: settlement.method ?? null,
    },
    canChooseOption: awaiting,
    canConfirmDeferral: awaiting && settlement.option === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
    canPay: awaiting && settlement.option === SETTLEMENT_OPTIONS.PAY_NOW, // REQ-091
    ...extra,
  };
}

// The record that settled the request, as the settlement page shows it: a deferral (REQ-092) or a payment (REQ-091).
const presentRecord = (record) =>
  record
    ? {
        id: idOf(record._id),
        status: record.status,
        method: record.method ?? null,
        amount: record.amount,
        paidAt: record.paidAt ?? null,
        deferredChargeRef: record.deferredChargeRef ?? null,
        transactionRef: record.transactionRef ?? null,
        installment: record.installment?.label
          ? { label: record.installment.label, dueDate: record.installment.dueDate }
          : null,
        createdAt: record.createdAt ?? null,
        // REQ-102: a refund to the wallet or a cancelled deferred charge, with when and why
        reversal: record.reversal
          ? { at: record.reversal.at, reason: record.reversal.reason }
          : null,
      }
    : null;

// GET /api/my-extra-hours/requests: one page of the student's approved requests, newest first, each with its
// settlement status. Requests waiting for a choice come first so the student sees what needs action.
export async function listMyApprovedRequests(userId, { page, limit }) {
  const student = await findStudent(userId);
  const { items, meta } = await paginate(
    ExtraHoursRequest,
    { student: student._id, status: APPROVED },
    {
      page,
      limit,
      sort: { decidedAt: -1, createdAt: -1 },
      select: 'term courses totalHours totalCost decidedAt responseNote settlement',
      populate: VIEW_POPULATE,
    },
  );
  return { items: items.map((request) => present(request)), meta };
}

// What the settlement pages show besides the request itself: the term and each course's catalogue name. One populate
// call with both paths. Only the read-only views use it; the payment code keeps findMyApprovedRequest unchanged.
const VIEW_POPULATE = [
  { path: 'term', select: 'academicYear season' },
  { path: 'courses.course', select: 'name' },
];

// Loads one approved request of this student, or 404 (another student's request is "not found" too).
// `withCourseNames` also reads each course's catalogue name, for the settlement page only.
export async function findMyApprovedRequest(
  student,
  id,
  { session, withCourseNames = false } = {},
) {
  const request = await ExtraHoursRequest.findOne(
    { _id: id, student: student._id, status: APPROVED },
    'term courses totalHours totalCost decidedAt responseNote settlement',
    { session },
  )
    .populate(withCourseNames ? VIEW_POPULATE : { path: 'term', select: 'academicYear season' })
    .lean();
  if (!request) throw ApiError.notFound('This approved extra-hours request was not found');
  return request;
}

// REQ-093: the newest card payment of this request that was declined or cancelled, shown with a Retry button while the
// student can still pay.
const lastUnfinishedAttempt = (studentId, requestId) =>
  FinancialRecord.findOne({
    student: studentId,
    request: requestId,
    status: { $in: [FINANCIAL_RECORD_STATUS.FAILED, FINANCIAL_RECORD_STATUS.CANCELLED] },
  })
    .sort({ createdAt: -1 })
    .lean();

// REQ-102: the newest cancellation request the student made for this request, as the settlement page shows it.
const presentCancellation = (item) =>
  item
    ? {
        id: String(item._id),
        status: item.status,
        reason: item.reason,
        createdAt: item.createdAt ?? null,
        decidedAt: item.decidedAt ?? null,
        decisionNote: item.decisionNote ?? null,
      }
    : null;

// GET /api/my-extra-hours/requests/:id: one approved request, the installment it would be deferred to while the
// choice is open, and the record that settled it once it is settled. While the student can pay (REQ-091) it also
// gives the wallet balance and whether card payment is set up, so the page can offer only what works.
// REQ-102: also the newest cancellation request (`cancellation`) and whether the student may ask to cancel now
// (`canRequestCancellation`: paid or deferred, not reversed, and no request waiting for a decision).
export async function getMySettlement(userId, id) {
  const student = await findStudent(userId);
  const request = await findMyApprovedRequest(student, id, { withCourseNames: true });
  const awaiting = request.settlement?.status === AWAITING_PAYMENT_CHOICE;
  const canPay = awaiting && request.settlement?.option === SETTLEMENT_OPTIONS.PAY_NOW;
  const [installment, record, wallet, attempt, cancellation] = await Promise.all([
    awaiting && request.term ? nextInstallment(request.term) : null,
    request.settlement?.financialRecord
      ? FinancialRecord.findOne({
          _id: request.settlement.financialRecord,
          student: student._id,
        }).lean()
      : null,
    canPay ? Wallet.findOne({ student: student._id }, 'balance').lean() : null,
    canPay ? lastUnfinishedAttempt(student._id, request._id) : null,
    CancellationRequest.findOne({ request: request._id, student: student._id })
      .sort({ createdAt: -1 })
      .lean(),
  ]);
  const settled = [PAID, DEFERRED_TO_NEXT_INSTALLMENT].includes(request.settlement?.status);
  return present(request, {
    cancellation: presentCancellation(cancellation),
    canRequestCancellation:
      settled &&
      Boolean(record) &&
      !record.reversal &&
      cancellation?.status !== CANCELLATION_REQUEST_STATUS.PENDING,
    nextInstallment: installment,
    record: presentRecord(record),
    payment: canPay
      ? {
          walletBalance: wallet?.balance ?? 0,
          cardAvailable: isStripeConfigured(),
          lastAttempt: attempt
            ? {
                status: attempt.status,
                reason: attempt.failureReason ?? null,
                at: attempt.createdAt ?? null,
              }
            : null,
        }
      : null,
  });
}

// The 409 message when the request is no longer waiting for a choice.
export const notAwaiting = (status) =>
  status === DEFERRED_TO_NEXT_INSTALLMENT
    ? 'This request was already added to your next installment'
    : `This request is no longer waiting for a payment choice (it is ${String(status ?? 'not started').replace(/_/g, ' ')})`;

// REQ-090 (PUT /api/my-extra-hours/requests/:id/option): saves the student's choice. The request stays
// "awaiting payment choice" until the choice is confirmed (a payment in REQ-091, a deferral in REQ-092), so the
// student can still change it.
export async function chooseOption(userId, id, { option }) {
  const student = await findStudent(userId);
  const request = await findMyApprovedRequest(student, id);
  if (request.settlement?.status !== AWAITING_PAYMENT_CHOICE) {
    throw ApiError.conflict(notAwaiting(request.settlement?.status));
  }
  const saved = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: id,
      student: student._id,
      status: APPROVED,
      'settlement.status': AWAITING_PAYMENT_CHOICE,
    },
    { $set: { 'settlement.option': option } },
    { returnDocument: 'after' },
  ).lean();
  if (!saved)
    throw ApiError.conflict('This request changed meanwhile. Reload it to see where it stands');
  return getMySettlement(userId, id);
}

// A unique, readable reference for a deferred charge, e.g. "DEF-3F9A1C2B7D4E".
const newDeferredChargeRef = () =>
  `DEF-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;

// REQ-092 (POST /api/my-extra-hours/requests/:id/defer): confirms "next installment". In one transaction it creates the
// outstanding deferred charge (a FinancialRecord linked to the next installment) and marks the request deferred,
// which activates the approved hours and courses at once (they count from now and no longer block processing).
// The wallet and the gateway are never charged.
export async function confirmDeferral(userId, id) {
  const student = await findStudent(userId);
  const at = new Date();

  const { request, record } = await runInTransaction(async (session) => {
    const current = await findMyApprovedRequest(student, id, { session });
    if (current.settlement?.status !== AWAITING_PAYMENT_CHOICE) {
      throw ApiError.conflict(notAwaiting(current.settlement?.status));
    }
    if (current.settlement?.option !== SETTLEMENT_OPTIONS.NEXT_INSTALLMENT) {
      throw ApiError.conflict('Choose "Next installment" before confirming the deferral');
    }

    const installment = nextInstallment(current.term);
    const [created] = await FinancialRecord.create(
      [
        {
          student: student._id,
          request: current._id,
          option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
          method: null,
          amount: current.totalCost,
          status: FINANCIAL_RECORD_STATUS.DEFERRED,
          deferredChargeRef: newDeferredChargeRef(),
          installment,
        },
      ],
      { session },
    );

    // only while it is still waiting, so a second click or a payment at the same time cannot settle it twice
    const saved = await ExtraHoursRequest.findOneAndUpdate(
      {
        _id: id,
        student: student._id,
        status: APPROVED,
        'settlement.status': AWAITING_PAYMENT_CHOICE,
        'settlement.option': SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
      },
      {
        $set: {
          'settlement.status': DEFERRED_TO_NEXT_INSTALLMENT,
          'settlement.financialRecord': created._id,
        },
        $push: { history: { status: DEFERRED_TO_NEXT_INSTALLMENT, by: userId, at } },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!saved)
      throw ApiError.conflict('This request changed meanwhile. Reload it to see where it stands');
    return { request: saved, record: created };
  });

  await recomputeWorkflowState(student._id);
  await notifyEvent('payment.deferred', {
    users: [student.user],
    requestId: record._id,
    amount: record.amount,
  });
  return getMySettlement(userId, request._id);
}
