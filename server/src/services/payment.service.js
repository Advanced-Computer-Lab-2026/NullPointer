import { randomUUID } from 'node:crypto';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import FinancialRecord from '../models/FinancialRecord.js';
import Wallet from '../models/Wallet.js';
import WalletTransaction from '../models/WalletTransaction.js';
import { env } from '../config/env.js';
import {
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  WALLET_TRANSACTION_TYPES,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { runInTransaction } from '../utils/transaction.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import {
  createCheckoutSession,
  expireCheckoutSession,
  getCheckoutSession,
} from './stripeGateway.js';
import {
  findMyApprovedRequest,
  findStudent,
  getMySettlement,
  notAwaiting,
} from './settlement.service.js';

// REQ-091: an advising student pays an approved extra-hours request now, from the wallet or by card through the
// sandbox gateway (Stripe Checkout). Workbook: "Wallet payment requires a sufficient balance; split payments are not
// required. The gateway is a sandbox, and the platform must not store card numbers, CVVs or gateway passwords. Apply the
// approved hours and courses only after successful payment." The hours are applied by the request becoming `paid`:
// from then on it no longer blocks processing the term's schedule (extraHours.service.js).
// REQ-093: a card payment the student leaves without paying (declined, then Back; or Back at once) is recorded as a
// failed or cancelled attempt; the request stays awaiting payment, so the student can retry. Owner: Omar Ahmed.

const { APPROVED } = EXTRA_HOURS_DECISION;
const { AWAITING_PAYMENT_CHOICE, PAID } = SETTLEMENT_STATUS;
const CHANGED = 'This request changed meanwhile. Reload it to see where it stands';

const money = (amount) =>
  `EGP ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
const termName = (term) => (term?.season ? `${term.season} ${term.academicYear}` : 'extra hours');

// A unique, readable reference for a wallet payment, e.g. "WAL-3F9A1C2B7D4E".
const newWalletRef = () => `WAL-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;

// Paying is allowed only while the request waits for a choice and "Pay now" is the saved choice.
function assertCanPay(request) {
  if (request.settlement?.status !== AWAITING_PAYMENT_CHOICE) {
    throw ApiError.conflict(notAwaiting(request.settlement?.status));
  }
  if (request.settlement?.option !== SETTLEMENT_OPTIONS.PAY_NOW) {
    throw ApiError.conflict('Choose "Pay now" and save it before paying');
  }
}

// Marks the request paid, only while it is still waiting with "Pay now" chosen (a second click, a deferral or another
// payment at the same moment cannot settle it twice). Returns the updated request or null.
const markPaid = ({ studentId, requestId, method, recordId, userId, at, session }) =>
  ExtraHoursRequest.findOneAndUpdate(
    {
      _id: requestId,
      student: studentId,
      status: APPROVED,
      'settlement.status': AWAITING_PAYMENT_CHOICE,
      'settlement.option': SETTLEMENT_OPTIONS.PAY_NOW,
    },
    {
      $set: {
        'settlement.status': PAID,
        'settlement.method': method,
        'settlement.financialRecord': recordId,
      },
      $push: { history: { status: PAID, by: userId, at } },
    },
    { session, returnDocument: 'after' },
  ).lean();

// After a payment is saved (outside the transaction): the workflow status and the student's notification.
async function afterPaid(student, record) {
  await recomputeWorkflowState(student._id);
  await notifyEvent('payment.paid', {
    users: [student.user],
    requestId: record._id,
    amount: record.amount,
  });
}

// POST /api/my-extra-hours/requests/:id/pay/wallet. One transaction (schema.md decision 15): debit the wallet only if
// the balance covers the whole amount, one WalletTransaction, one paid FinancialRecord, the request becomes paid.
export async function payWithWallet(userId, id) {
  const student = await findStudent(userId);
  const at = new Date();

  const record = await runInTransaction(async (session) => {
    const request = await findMyApprovedRequest(student, id, { session });
    assertCanPay(request);
    const amount = request.totalCost;

    const wallet = await Wallet.findOneAndUpdate(
      { student: student._id, balance: { $gte: amount } },
      { $inc: { balance: -amount } },
      { session, returnDocument: 'after' },
    );
    if (!wallet) {
      const current = await Wallet.findOne({ student: student._id }, 'balance', { session }).lean();
      throw ApiError.conflict(
        `Your wallet balance (${money(current?.balance ?? 0)}) is less than ${money(amount)}. ` +
          'Pay by card instead',
      );
    }

    const [created] = await FinancialRecord.create(
      [
        {
          student: student._id,
          request: request._id,
          option: SETTLEMENT_OPTIONS.PAY_NOW,
          method: PAYMENT_METHODS.WALLET,
          amount,
          status: FINANCIAL_RECORD_STATUS.PAID,
          transactionRef: newWalletRef(),
          paidAt: at,
        },
      ],
      { session },
    );
    await WalletTransaction.create(
      [
        {
          student: student._id,
          type: WALLET_TRANSACTION_TYPES.DEBIT,
          amount,
          balanceAfter: wallet.balance,
          description: `Extra hours payment, ${termName(request.term)}`,
          related: { kind: 'FinancialRecord', id: created._id },
        },
      ],
      { session },
    );

    const saved = await markPaid({
      studentId: student._id,
      requestId: request._id,
      method: PAYMENT_METHODS.WALLET,
      recordId: created._id,
      userId,
      at,
      session,
    });
    if (!saved) throw ApiError.conflict(CHANGED);
    return created;
  });

  await afterPaid(student, record);
  return getMySettlement(userId, id);
}

// POST /api/my-extra-hours/requests/:id/pay/card: opens a Stripe Checkout page for the request's total and returns
// { checkoutUrl, sessionId }. Nothing is saved yet: the payment is recorded only when Stripe says it was paid
// (confirmCardPayment), and an unfinished one when the student comes back without paying (recordUnfinishedCardPayment).
// The page keeps sessionId for that return, because Stripe adds it only to the success link. A retry (REQ-093) is
// simply a new session.
export async function startCardPayment(userId, id) {
  const student = await findStudent(userId);
  const request = await findMyApprovedRequest(student, id);
  assertCanPay(request);

  const back = `${env.clientUrl}/extra-hours-settlement/${request._id}`;
  const checkout = await createCheckoutSession({
    amount: request.totalCost,
    description: `Extra credit hours, ${termName(request.term)} (${request.totalHours} hours)`,
    requestId: String(request._id),
    studentId: String(student._id),
    // Stripe fills in {CHECKOUT_SESSION_ID}; the page sends it back to confirmCardPayment
    successUrl: `${back}?payment=done&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${back}?payment=cancelled`,
  });
  return { checkoutUrl: checkout.url, sessionId: checkout.id };
}

// A session is used only for the request and student it was opened for (Stripe returns our metadata).
function assertBelongs(checkout, id, student) {
  if (
    checkout.metadata.requestId !== String(id) ||
    checkout.metadata.studentId !== String(student._id)
  ) {
    throw ApiError.notFound('This card payment does not belong to this request');
  }
}

// POST /api/my-extra-hours/requests/:id/pay/card/confirm { sessionId }: after Stripe sends the student back, asks
// Stripe whether the session was paid and records the payment once (Stripe's payment id is the unique transactionRef,
// so a reload or a second tab records nothing new).
export async function confirmCardPayment(userId, id, { sessionId }) {
  const student = await findStudent(userId);
  const checkout = await getCheckoutSession(sessionId);
  assertBelongs(checkout, id, student);
  if (!checkout.paid) {
    throw ApiError.conflict(
      checkout.declineMessage
        ? `The card payment did not go through: ${checkout.declineMessage} Nothing was charged`
        : 'The card payment was not completed. Nothing was charged',
    );
  }

  const already = await FinancialRecord.exists({ transactionRef: checkout.paymentIntentId });
  if (already) return getMySettlement(userId, id);

  const at = new Date();
  let result;
  try {
    result = await runInTransaction(async (session) => {
      // Not findMyApprovedRequest: the card was charged, so the payment is recorded even when the request is no longer
      // approved (it must never be lost); only the request's own state decides whether it becomes paid.
      const request = await ExtraHoursRequest.findOne(
        { _id: id, student: student._id },
        'status totalCost settlement',
        { session },
      ).lean();
      const [created] = await FinancialRecord.create(
        [
          {
            student: student._id,
            request: request?._id ?? id,
            option: SETTLEMENT_OPTIONS.PAY_NOW,
            method: PAYMENT_METHODS.GATEWAY,
            amount: checkout.amount,
            status: FINANCIAL_RECORD_STATUS.PAID,
            transactionRef: checkout.paymentIntentId,
            paidAt: at,
          },
        ],
        { session },
      );
      const problem = whyNotSettled(request, checkout);
      if (problem) return { record: created, problem };
      const saved = await markPaid({
        studentId: student._id,
        requestId: request._id,
        method: PAYMENT_METHODS.GATEWAY,
        recordId: created._id,
        userId,
        at,
        session,
      });
      // The card was charged, so the payment is kept even when the request was settled another way meanwhile
      // (for example from the wallet in a second tab); that payment is then refunded under REQ-102.
      return { record: created, problem: saved ? null : SETTLED_MEANWHILE };
    });
  } catch (err) {
    // the same payment confirmed twice at the same moment: the first one recorded it
    if (err?.code === 11000) return getMySettlement(userId, id);
    throw err;
  }

  if (result.problem) {
    const { record } = result;
    // details.cardCharged tells the page that the card WAS charged and recorded, so it must not say "not recorded"
    throw new ApiError(
      409,
      `${result.problem} Your payment of ${money(record.amount)} was recorded ` +
        `(reference ${record.transactionRef}); ask the finance office for a refund`,
      { cardCharged: true, transactionRef: record.transactionRef },
    );
  }
  await afterPaid(student, result.record);
  return getMySettlement(userId, id);
}

const SETTLED_MEANWHILE = 'This request was already settled before your card payment finished.';

// Why a charged card payment cannot settle the request, or null when it can. The session is created by this server
// for the request's totalCost in EGP, so a different amount or currency means the request changed after the payment
// started; it is never settled with the wrong amount.
function whyNotSettled(request, checkout) {
  if (!request || request.status !== APPROVED) {
    return 'This request can no longer be paid (it is not an approved request any more).';
  }
  if (checkout.currency !== 'egp' || checkout.amount !== request.totalCost) {
    return (
      `The amount paid at the gateway (${money(checkout.amount)}) does not match the approved total ` +
      `(${money(request.totalCost)}).`
    );
  }
  return null;
}

// POST /api/my-extra-hours/requests/:id/pay/card/cancel { sessionId } (REQ-093): the student came back from Stripe
// without paying. The session is closed first, so it can no longer be paid after this, then the attempt is recorded:
// "failed" with the gateway's reason when a card was declined, otherwise "cancelled". The request stays awaiting
// payment, so the student can retry, pay from the wallet or choose the next installment. If Stripe says the session
// was paid after all, the payment is recorded instead. Recording the same session again adds nothing.
export async function recordUnfinishedCardPayment(userId, id, { sessionId }) {
  const student = await findStudent(userId);
  let checkout = await getCheckoutSession(sessionId);
  assertBelongs(checkout, id, student);
  if (!checkout.paid && checkout.status === 'open') {
    checkout = await expireCheckoutSession(sessionId);
  }
  if (checkout.paid) return confirmCardPayment(userId, id, { sessionId });

  // A request settled meanwhile (for example from the wallet in another tab) gets no attempt: it no longer waits for
  // a payment, and the session is closed above, so nothing can be charged on it any more.
  const request = await findMyApprovedRequest(student, id);
  if (request.settlement?.status !== AWAITING_PAYMENT_CHOICE) return getMySettlement(userId, id);

  // the payment id when a card was tried, else the session id: either way unique, so it is recorded once
  const transactionRef = checkout.paymentIntentId ?? checkout.id;
  if (await FinancialRecord.exists({ transactionRef })) return getMySettlement(userId, id);

  const failed = Boolean(checkout.declineMessage);
  const reason = failed ? checkout.declineMessage.slice(0, 300) : null;
  const status = failed ? FINANCIAL_RECORD_STATUS.FAILED : FINANCIAL_RECORD_STATUS.CANCELLED;
  try {
    await runInTransaction(async (session) => {
      await FinancialRecord.create(
        [
          {
            student: student._id,
            request: request._id,
            option: SETTLEMENT_OPTIONS.PAY_NOW,
            method: PAYMENT_METHODS.GATEWAY,
            amount: request.totalCost,
            status,
            transactionRef,
            failureReason: reason,
          },
        ],
        { session },
      );
      // REQ-095: the request's history shows the failed or cancelled attempt. settlement.status is NOT changed: the
      // request still awaits payment (schema.md decision 24), so it keeps blocking processing until it is paid.
      await ExtraHoursRequest.updateOne(
        { _id: request._id, student: student._id, 'settlement.status': AWAITING_PAYMENT_CHOICE },
        { $push: { history: { status, by: userId, at: new Date(), note: attemptNote(reason) } } },
        { session },
      );
    });
  } catch (err) {
    // the same attempt recorded twice at the same moment (a reload): the first one kept it
    if (err?.code !== 11000) throw err;
  }
  return getMySettlement(userId, id);
}

// The history note of an unfinished card payment (REQ-093, shown by REQ-095).
const attemptNote = (reason) =>
  `${reason ? `Card payment failed: ${reason}` : 'Card payment cancelled.'} Nothing was charged; ` +
  'the request still awaits payment.';
