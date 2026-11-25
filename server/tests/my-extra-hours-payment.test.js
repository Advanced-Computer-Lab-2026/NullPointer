import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../src/models/FinancialRecord.js';
import Wallet from '../src/models/Wallet.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import { env } from '../src/config/env.js';
import { signToken } from '../src/utils/jwt.js';
import { ApiError } from '../src/utils/ApiError.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import {
  createCheckoutSession,
  expireCheckoutSession,
  getCheckoutSession,
} from '../src/services/stripeGateway.js';
import {
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  ROLES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  WALLET_TRANSACTION_TYPES,
} from '../src/config/constants.js';

// REQ-091: pay an approved extra-hours request now, from the wallet or by card (Stripe Checkout, sandbox).
// The models, Stripe and the helpers are mocked, so no database or network is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), updateOne: vi.fn() },
}));
// REQ-102: the settlement page also reads the newest cancellation request (none unless a test sets one)
vi.mock('../src/models/CancellationRequest.js', () => ({
  default: { findOne: vi.fn(() => ({ sort: () => ({ lean: async () => null }) })) },
}));
vi.mock('../src/models/FinancialRecord.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn(), exists: vi.fn() },
}));
vi.mock('../src/models/Wallet.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/WalletTransaction.js', () => ({ default: { create: vi.fn() } }));
vi.mock('../src/services/stripeGateway.js', () => ({
  createCheckoutSession: vi.fn(),
  expireCheckoutSession: vi.fn(),
  getCheckoutSession: vi.fn(),
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const REQUEST_ID = id(0x701);
const RECORD_ID = id(0x801);
const TERM = { _id: id(0x101), academicYear: '2026/2027', season: 'Winter' };
const URL = `/api/my-extra-hours/requests/${REQUEST_ID}`;
const SESSION_ID = 'cs_test_a1B2c3D4';
const INTENT_ID = 'pi_3Abc123';

// A query chain: every builder method returns the chain, and lean() resolves to `value`.
const chain = (value) => {
  const query = {};
  ['select', 'sort', 'populate', 'skip', 'limit'].forEach((method) => {
    query[method] = vi.fn(() => query);
  });
  query.lean = vi.fn(async () => value);
  return query;
};

const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@student.guc.edu.eg', fullName: 'X', role })}`;
};

// An approved request with "Pay now" saved, as the database returns it after the term populate.
const payNowRequest = (settlement = {}) => ({
  _id: REQUEST_ID,
  student: STUDENT_ID,
  term: TERM,
  courses: [{ courseCode: 'CSEN 601', hours: 4, isRepeat: false, rate: 1300, subtotal: 5200 }],
  totalHours: 4,
  totalCost: 5200,
  status: EXTRA_HOURS_DECISION.APPROVED,
  decidedAt: new Date('2026-11-01T10:00:00Z'),
  responseNote: '',
  settlement: {
    status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    option: SETTLEMENT_OPTIONS.PAY_NOW,
    ...settlement,
  },
});

const paidRequest = (method) =>
  payNowRequest({ status: SETTLEMENT_STATUS.PAID, method, financialRecord: RECORD_ID });

// Stripe's answer for a Checkout session (the shape stripeGateway.getCheckoutSession returns).
const checkoutSession = (overrides = {}) => ({
  id: SESSION_ID,
  paid: true,
  status: 'complete',
  amount: 5200,
  currency: 'egp',
  metadata: { requestId: String(REQUEST_ID), studentId: String(STUDENT_ID) },
  paymentIntentId: INTENT_ID,
  declineMessage: null,
  ...overrides,
});

let savedKey;
beforeEach(() => {
  vi.clearAllMocks();
  savedKey = env.stripe.secretKey;
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID }));
  ExtraHoursRequest.findOne.mockReturnValue(chain(payNowRequest()));
  ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
  ExtraHoursRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });
  FinancialRecord.findOne.mockReturnValue(chain(null));
  FinancialRecord.create.mockImplementation(async ([doc]) => [{ _id: RECORD_ID, ...doc }]);
  FinancialRecord.exists.mockResolvedValue(null);
  Wallet.findOne.mockReturnValue(chain({ balance: 6000 }));
  Wallet.findOneAndUpdate.mockResolvedValue({ balance: 800 });
  WalletTransaction.create.mockResolvedValue([{}]);
});
afterEach(() => {
  env.stripe.secretKey = savedKey;
});

describe('access (REQ-091)', () => {
  it('needs a login', async () => {
    const res = await request(app).post(`${URL}/pay/wallet`).send({});
    expect(res.status).toBe(401);
  });

  it('is only for advising students', async () => {
    const res = await request(app)
      .post(`${URL}/pay/card`)
      .set('Authorization', loginAs(ROLES.ADVISOR))
      .send({});
    expect(res.status).toBe(403);
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });

  it('answers 404 for a request that is not one of my approved requests', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(chain(null));
    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(404);
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('GET /requests/:id with "Pay now" chosen (REQ-091)', () => {
  it('offers payment with my wallet balance and whether card payment is set up', async () => {
    env.stripe.secretKey = 'sk_test_123';
    Wallet.findOne.mockReturnValue(chain({ balance: 6000 }));
    const res = await request(app).get(URL).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.canPay).toBe(true);
    expect(res.body.data.payment).toEqual({
      walletBalance: 6000,
      cardAvailable: true,
      lastAttempt: null,
    });
  });

  it('says card payment is not set up without a key, and never accepts a live key', async () => {
    Wallet.findOne.mockReturnValue(chain(null));
    env.stripe.secretKey = '';
    let res = await request(app).get(URL).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.body.data.payment).toEqual({
      walletBalance: 0,
      cardAvailable: false,
      lastAttempt: null,
    });

    env.stripe.secretKey = 'sk_live_123';
    res = await request(app).get(URL).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.body.data.payment.cardAvailable).toBe(false);
  });
});

describe('POST /requests/:id/pay/wallet (REQ-091)', () => {
  it('debits the wallet, records the payment, marks the request paid, then updates the workflow and notifies me', async () => {
    ExtraHoursRequest.findOne
      .mockReturnValueOnce(chain(payNowRequest()))
      .mockReturnValue(chain(paidRequest(PAYMENT_METHODS.WALLET)));
    FinancialRecord.findOne.mockReturnValue(
      chain({
        _id: RECORD_ID,
        status: FINANCIAL_RECORD_STATUS.PAID,
        method: PAYMENT_METHODS.WALLET,
        amount: 5200,
        transactionRef: 'WAL-ABCDEF123456',
        paidAt: new Date('2026-11-13T10:00:00Z'),
      }),
    );

    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});

    expect(res.status).toBe(200);
    // only when the balance covers the whole amount (no split payments)
    const [walletFilter, walletUpdate] = Wallet.findOneAndUpdate.mock.calls[0];
    expect(walletFilter).toEqual({ student: STUDENT_ID, balance: { $gte: 5200 } });
    expect(walletUpdate).toEqual({ $inc: { balance: -5200 } });

    const [[record]] = FinancialRecord.create.mock.calls[0];
    expect(record).toMatchObject({
      student: STUDENT_ID,
      request: REQUEST_ID,
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.WALLET,
      amount: 5200,
      status: FINANCIAL_RECORD_STATUS.PAID,
    });
    expect(record.transactionRef).toMatch(/^WAL-[0-9A-F]{12}$/);
    expect(record.paidAt).toBeInstanceOf(Date);

    const [[debit]] = WalletTransaction.create.mock.calls[0];
    expect(debit).toMatchObject({
      student: STUDENT_ID,
      type: WALLET_TRANSACTION_TYPES.DEBIT,
      amount: 5200,
      balanceAfter: 800,
      description: 'Extra hours payment, Winter 2026/2027',
      related: { kind: 'FinancialRecord', id: RECORD_ID },
    });

    const [filter, update] = ExtraHoursRequest.findOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({
      _id: REQUEST_ID,
      student: STUDENT_ID,
      status: EXTRA_HOURS_DECISION.APPROVED,
      'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      'settlement.option': SETTLEMENT_OPTIONS.PAY_NOW,
    });
    expect(update.$set).toEqual({
      'settlement.status': SETTLEMENT_STATUS.PAID,
      'settlement.method': PAYMENT_METHODS.WALLET,
      'settlement.financialRecord': RECORD_ID,
    });
    expect(update.$push.history).toMatchObject({ status: SETTLEMENT_STATUS.PAID, by: USER_ID });

    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith('payment.paid', {
      users: [USER_ID],
      requestId: RECORD_ID,
      amount: 5200,
    });
    expect(res.body.data.settlement).toEqual({
      status: SETTLEMENT_STATUS.PAID,
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.WALLET,
    });
    expect(res.body.data.canPay).toBe(false);
    expect(res.body.data.payment).toBeNull();
    expect(res.body.data.record).toMatchObject({
      status: FINANCIAL_RECORD_STATUS.PAID,
      method: PAYMENT_METHODS.WALLET,
      amount: 5200,
      transactionRef: 'WAL-ABCDEF123456',
    });
  });

  it('refuses when the balance is too low and changes nothing', async () => {
    Wallet.findOneAndUpdate.mockResolvedValue(null);
    Wallet.findOne.mockReturnValue(chain({ balance: 1000 }));
    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'Your wallet balance (EGP 1,000.00) is less than EGP 5,200.00. Pay by card instead',
    );
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(WalletTransaction.create).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('treats a student without a wallet as a zero balance', async () => {
    Wallet.findOneAndUpdate.mockResolvedValue(null);
    Wallet.findOne.mockReturnValue(chain(null));
    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/^Your wallet balance \(EGP 0\.00\)/);
  });

  it('refuses before "Pay now" is chosen and does not touch the wallet', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(payNowRequest({ option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT })),
    );
    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Choose "Pay now" and save it before paying');
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('cannot pay a request that is already settled', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(chain(paidRequest(PAYMENT_METHODS.WALLET)));
    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/no longer waiting for a payment choice \(it is paid\)/);
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rolls back and does not notify when the request changed meanwhile', async () => {
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'This request changed meanwhile. Reload it to see where it stands',
    );
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('ignores an amount sent by the browser and charges the approved total', async () => {
    const res = await request(app)
      .post(`${URL}/pay/wallet`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({ amount: 1 });
    expect(res.status).toBe(200);
    expect(Wallet.findOneAndUpdate.mock.calls[0][1]).toEqual({ $inc: { balance: -5200 } });
  });
});

describe('POST /requests/:id/pay/card (REQ-091)', () => {
  it('opens a Stripe Checkout page for the total and saves nothing yet', async () => {
    createCheckoutSession.mockResolvedValue({
      id: SESSION_ID,
      url: 'https://checkout.stripe.com/c/pay/cs_test_a1B2c3D4',
    });
    const res = await request(app)
      .post(`${URL}/pay/card`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});

    expect(res.status).toBe(200);
    // the page keeps sessionId to record the attempt if the student comes back without paying (REQ-093)
    expect(res.body.data).toEqual({
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_a1B2c3D4',
      sessionId: SESSION_ID,
    });
    const [args] = createCheckoutSession.mock.calls[0];
    const back = `${env.clientUrl}/extra-hours-settlement/${REQUEST_ID}`;
    expect(args).toEqual({
      amount: 5200,
      description: 'Extra credit hours, Winter 2026/2027 (4 hours)',
      requestId: String(REQUEST_ID),
      studentId: String(STUDENT_ID),
      successUrl: `${back}?payment=done&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${back}?payment=cancelled`,
    });
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('passes on the gateway error when card payment is not set up', async () => {
    createCheckoutSession.mockRejectedValue(
      new ApiError(
        503,
        'Card payment is not set up on this server yet. Pay with your wallet or try again later',
      ),
    );
    const res = await request(app)
      .post(`${URL}/pay/card`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/not set up/);
  });

  it('refuses before "Pay now" is chosen and never contacts Stripe', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(chain(payNowRequest({ option: undefined })));
    const res = await request(app)
      .post(`${URL}/pay/card`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send({});
    expect(res.status).toBe(409);
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });
});

describe('POST /requests/:id/pay/card/confirm (REQ-091)', () => {
  const confirm = (body = { sessionId: SESSION_ID }) =>
    request(app)
      .post(`${URL}/pay/card/confirm`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send(body);

  it('rejects a missing or malformed session id, and a live one', async () => {
    for (const body of [{}, { sessionId: 'abc' }, { sessionId: 'cs_live_a1B2' }]) {
      const res = await confirm(body);
      expect(res.status).toBe(400);
    }
    expect(getCheckoutSession).not.toHaveBeenCalled();
  });

  it('records the card payment that Stripe confirms, marks the request paid and notifies me', async () => {
    getCheckoutSession.mockResolvedValue(checkoutSession());
    const res = await confirm();

    expect(res.status).toBe(200);
    expect(getCheckoutSession).toHaveBeenCalledWith(SESSION_ID);
    const [[record]] = FinancialRecord.create.mock.calls[0];
    expect(record).toMatchObject({
      student: STUDENT_ID,
      request: REQUEST_ID,
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.GATEWAY,
      amount: 5200,
      status: FINANCIAL_RECORD_STATUS.PAID,
      transactionRef: INTENT_ID,
    });
    // only Stripe's references and the result: no card data exists on this side
    expect(Object.keys(record).sort()).toEqual(
      [
        'amount',
        'method',
        'option',
        'paidAt',
        'request',
        'status',
        'student',
        'transactionRef',
      ].sort(),
    );
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    const [, update] = ExtraHoursRequest.findOneAndUpdate.mock.calls[0];
    expect(update.$set['settlement.method']).toBe(PAYMENT_METHODS.GATEWAY);
    expect(update.$set['settlement.status']).toBe(SETTLEMENT_STATUS.PAID);
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith('payment.paid', {
      users: [USER_ID],
      requestId: RECORD_ID,
      amount: 5200,
    });
  });

  it('refuses a session that belongs to another request or student and saves nothing', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({
        metadata: { requestId: String(id(0x799)), studentId: String(STUDENT_ID) },
      }),
    );
    let res = await confirm();
    expect(res.status).toBe(404);

    getCheckoutSession.mockResolvedValue(
      checkoutSession({
        metadata: { requestId: String(REQUEST_ID), studentId: String(id(0x599)) },
      }),
    );
    res = await confirm();
    expect(res.status).toBe(404);
    expect(FinancialRecord.create).not.toHaveBeenCalled();
  });

  it('says why when the card was declined, and saves nothing', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({
        paid: false,
        status: 'open',
        declineMessage: 'Your card has insufficient funds.',
      }),
    );
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'The card payment did not go through: Your card has insufficient funds. Nothing was charged',
    );
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('says the payment was not completed when the student left Stripe without paying', async () => {
    getCheckoutSession.mockResolvedValue(checkoutSession({ paid: false, status: 'open' }));
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('The card payment was not completed. Nothing was charged');
  });

  it('records nothing new when the same payment is confirmed again (reload or second tab)', async () => {
    getCheckoutSession.mockResolvedValue(checkoutSession());
    FinancialRecord.exists.mockResolvedValue({ _id: RECORD_ID });
    ExtraHoursRequest.findOne.mockReturnValue(chain(paidRequest(PAYMENT_METHODS.GATEWAY)));
    const res = await confirm();
    expect(res.status).toBe(200);
    expect(FinancialRecord.exists).toHaveBeenCalledWith({ transactionRef: INTENT_ID });
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
    expect(res.body.data.settlement.status).toBe(SETTLEMENT_STATUS.PAID);
  });

  it('treats a duplicate reference at the same moment as already recorded', async () => {
    getCheckoutSession.mockResolvedValue(checkoutSession());
    FinancialRecord.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    const res = await confirm();
    expect(res.status).toBe(200);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('keeps a charged payment when the request was settled another way meanwhile and says to ask for a refund', async () => {
    getCheckoutSession.mockResolvedValue(checkoutSession());
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(FinancialRecord.create).toHaveBeenCalled();
    expect(res.body.message).toBe(
      'This request was already settled before your card payment finished. Your payment of EGP 5,200.00 ' +
        `was recorded (reference ${INTENT_ID}); ask the finance office for a refund`,
    );
    // the page reads this to say the card WAS charged and recorded
    expect(res.body.details).toEqual({ cardCharged: true, transactionRef: INTENT_ID });
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('keeps a charged payment when the request is no longer approved, and never marks it paid', async () => {
    getCheckoutSession.mockResolvedValue(checkoutSession());
    ExtraHoursRequest.findOne.mockReturnValue(
      chain({ ...payNowRequest(), status: EXTRA_HOURS_DECISION.WITHDRAWN }),
    );
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(FinancialRecord.create.mock.calls[0][0][0]).toMatchObject({
      request: REQUEST_ID,
      status: FINANCIAL_RECORD_STATUS.PAID,
      transactionRef: INTENT_ID,
    });
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(res.body.message).toMatch(/^This request can no longer be paid/);
    expect(res.body.message).toMatch(/was recorded \(reference pi_3Abc123\)/);
    expect(res.body.details.cardCharged).toBe(true);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('keeps a charged payment of the wrong amount or currency, and never marks the request paid', async () => {
    for (const paid of [{ amount: 4000 }, { currency: 'usd' }]) {
      vi.clearAllMocks();
      getCheckoutSession.mockResolvedValue(checkoutSession(paid));
      const res = await confirm();
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/does not match the approved total \(EGP 5,200.00\)/);
      expect(FinancialRecord.create).toHaveBeenCalled();
      expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
      expect(notifyEvent).not.toHaveBeenCalled();
    }
  });
});

describe('POST /requests/:id/pay/card/cancel (REQ-093)', () => {
  const cancel = (body = { sessionId: SESSION_ID }) =>
    request(app)
      .post(`${URL}/pay/card/cancel`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT))
      .send(body);

  it('closes the session and records a declined card as failed, with the reason', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({ paid: false, status: 'open', declineMessage: 'Your card was declined.' }),
    );
    expireCheckoutSession.mockResolvedValue(
      checkoutSession({
        paid: false,
        status: 'expired',
        declineMessage: 'Your card was declined.',
      }),
    );
    const res = await cancel();

    expect(res.status).toBe(200);
    expect(expireCheckoutSession).toHaveBeenCalledWith(SESSION_ID);
    const [[record]] = FinancialRecord.create.mock.calls[0];
    expect(record).toEqual({
      student: STUDENT_ID,
      request: REQUEST_ID,
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.GATEWAY,
      amount: 5200,
      status: FINANCIAL_RECORD_STATUS.FAILED,
      transactionRef: INTENT_ID,
      failureReason: 'Your card was declined.',
    });
    // REQ-095: the attempt is added to the request's history, but its settlement status is not changed
    const [filter, update] = ExtraHoursRequest.updateOne.mock.calls[0];
    expect(filter).toEqual({
      _id: REQUEST_ID,
      student: STUDENT_ID,
      'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    });
    expect(Object.keys(update)).toEqual(['$push']);
    expect(update.$push.history).toMatchObject({
      status: FINANCIAL_RECORD_STATUS.FAILED,
      by: USER_ID,
      note: 'Card payment failed: Your card was declined. Nothing was charged; the request still awaits payment.',
    });
    // the request stays awaiting payment: nothing else changes and no one is notified
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
    expect(res.body.data.canPay).toBe(true);
  });

  it('records leaving without trying a card as cancelled, under the session id', async () => {
    const left = checkoutSession({ paid: false, status: 'open', paymentIntentId: null });
    getCheckoutSession.mockResolvedValue(left);
    expireCheckoutSession.mockResolvedValue({ ...left, status: 'expired' });
    const res = await cancel();

    expect(res.status).toBe(200);
    const [[record]] = FinancialRecord.create.mock.calls[0];
    expect(record).toMatchObject({
      status: FINANCIAL_RECORD_STATUS.CANCELLED,
      transactionRef: SESSION_ID,
      failureReason: null,
    });
    expect(ExtraHoursRequest.updateOne.mock.calls[0][1].$push.history).toMatchObject({
      status: FINANCIAL_RECORD_STATUS.CANCELLED,
      note: 'Card payment cancelled. Nothing was charged; the request still awaits payment.',
    });
  });

  it('records no attempt when the request was settled meanwhile (another tab), after closing the session', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({ paid: false, status: 'open', paymentIntentId: null }),
    );
    expireCheckoutSession.mockResolvedValue(
      checkoutSession({ paid: false, status: 'expired', paymentIntentId: null }),
    );
    ExtraHoursRequest.findOne.mockReturnValue(chain(paidRequest(PAYMENT_METHODS.WALLET)));
    const res = await cancel();
    expect(res.status).toBe(200);
    expect(expireCheckoutSession).toHaveBeenCalledWith(SESSION_ID);
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.updateOne).not.toHaveBeenCalled();
    expect(res.body.data.settlement.status).toBe(SETTLEMENT_STATUS.PAID);
  });

  it('does not close a session that is already expired', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({ paid: false, status: 'expired', paymentIntentId: null }),
    );
    const res = await cancel();
    expect(res.status).toBe(200);
    expect(expireCheckoutSession).not.toHaveBeenCalled();
    expect(FinancialRecord.create.mock.calls[0][0][0].status).toBe(
      FINANCIAL_RECORD_STATUS.CANCELLED,
    );
  });

  it('records the payment instead when Stripe says it was paid after all', async () => {
    getCheckoutSession
      .mockResolvedValueOnce(checkoutSession({ paid: false, status: 'open' }))
      .mockResolvedValue(checkoutSession());
    expireCheckoutSession.mockResolvedValue(checkoutSession());
    const res = await cancel();

    expect(res.status).toBe(200);
    const [[record]] = FinancialRecord.create.mock.calls[0];
    expect(record.status).toBe(FINANCIAL_RECORD_STATUS.PAID);
    expect(notifyEvent).toHaveBeenCalledWith('payment.paid', expect.anything());
  });

  it('records the same attempt only once', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({
        paid: false,
        status: 'expired',
        declineMessage: 'Your card was declined.',
      }),
    );
    FinancialRecord.exists.mockResolvedValue({ _id: RECORD_ID });
    const res = await cancel();
    expect(res.status).toBe(200);
    expect(FinancialRecord.exists).toHaveBeenCalledWith({ transactionRef: INTENT_ID });
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.updateOne).not.toHaveBeenCalled();
  });

  it('treats a duplicate reference at the same moment as already recorded', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({ paid: false, status: 'expired', paymentIntentId: null }),
    );
    FinancialRecord.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    const res = await cancel();
    expect(res.status).toBe(200);
  });

  it('refuses a session of another request and saves nothing', async () => {
    getCheckoutSession.mockResolvedValue(
      checkoutSession({
        paid: false,
        status: 'open',
        metadata: { requestId: String(id(0x799)), studentId: String(STUDENT_ID) },
      }),
    );
    const res = await cancel();
    expect(res.status).toBe(404);
    expect(expireCheckoutSession).not.toHaveBeenCalled();
    expect(FinancialRecord.create).not.toHaveBeenCalled();
  });

  it('rejects a missing or malformed session id', async () => {
    for (const body of [{}, { sessionId: 'abc' }, { sessionId: 'cs_live_a1B2' }]) {
      expect((await cancel(body)).status).toBe(400);
    }
    expect(getCheckoutSession).not.toHaveBeenCalled();
  });
});

describe('GET /requests/:id shows the last unfinished card payment (REQ-093)', () => {
  it('gives the newest failed or cancelled attempt while I can still pay', async () => {
    const attempts = chain({
      status: FINANCIAL_RECORD_STATUS.FAILED,
      failureReason: 'Your card has insufficient funds.',
      createdAt: new Date('2026-11-13T18:00:00Z'),
    });
    FinancialRecord.findOne.mockReturnValue(attempts);
    const res = await request(app).get(URL).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));

    expect(res.status).toBe(200);
    expect(res.body.data.payment.lastAttempt).toEqual({
      status: FINANCIAL_RECORD_STATUS.FAILED,
      reason: 'Your card has insufficient funds.',
      at: '2026-11-13T18:00:00.000Z',
    });
    expect(FinancialRecord.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      request: REQUEST_ID,
      status: { $in: [FINANCIAL_RECORD_STATUS.FAILED, FINANCIAL_RECORD_STATUS.CANCELLED] },
    });
    expect(attempts.sort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it('does not look for attempts once the request is paid', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(chain(paidRequest(PAYMENT_METHODS.GATEWAY)));
    const res = await request(app).get(URL).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.body.data.payment).toBeNull();
    expect(FinancialRecord.findOne).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: expect.anything() }),
    );
  });
});
