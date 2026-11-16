import { describe, it, expect, vi, beforeEach } from 'vitest';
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
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import { applySeatChanges } from '../src/services/advisingSeats.js';
import { signToken } from '../src/utils/jwt.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import {
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  ROLES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  WALLET_TRANSACTION_TYPES,
} from '../src/config/constants.js';

// REQ-102: the Coordinator or Administrator refunds a paid extra-hours charge to the wallet or cancels a deferred one,
// revoking the hours and removing the courses from an unprocessed advising schedule. The models and helpers are
// mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { find: vi.fn(), countDocuments: vi.fn(), findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/FinancialRecord.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/Wallet.js', () => ({ default: { findOneAndUpdate: vi.fn() } }));
vi.mock('../src/models/WalletTransaction.js', () => ({ default: { create: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/SlotChangeRequest.js', () => ({ default: { updateMany: vi.fn() } }));
vi.mock('../src/services/advisingSeats.js', () => ({
  applySeatChanges: vi.fn(),
  heldEntries: (schedule, entries = schedule?.entries ?? []) => (schedule?.seatsHeld ? entries : []),
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const BASE = '/api/extra-hours-reversals';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_USER_ID = id(0x902);
const STUDENT_ID = id(0x501);
const REQUEST_ID = id(0x701);
const RECORD_ID = id(0x801);
const CREDIT_ID = id(0x851);
const SCHEDULE_ID = id(0x601);
const TERM = { _id: id(0x101), academicYear: '2026/2027', season: 'Winter' };
const URL = `${BASE}/${REQUEST_ID}`;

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
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@guc.edu.eg', fullName: 'X', role })}`;
};
const asCoordinator = () => loginAs(ROLES.COORDINATOR);

const settledRequest = (status, extra = {}) => ({
  _id: REQUEST_ID,
  student: STUDENT_ID,
  term: TERM,
  courses: [
    { courseCode: 'HUMA 201', hours: 2, isRepeat: false, rate: 800, subtotal: 1600 },
    { courseCode: 'CSEN 601', hours: 1, isRepeat: true, rate: 800, subtotal: 800 },
  ],
  totalHours: 3,
  totalCost: 2400,
  status: EXTRA_HOURS_DECISION.APPROVED,
  decidedAt: new Date('2026-10-03T10:00:00Z'),
  settlement: {
    status,
    option:
      status === SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT
        ? SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
        : SETTLEMENT_OPTIONS.PAY_NOW,
    method: status === SETTLEMENT_STATUS.PAID ? PAYMENT_METHODS.WALLET : undefined,
    financialRecord: RECORD_ID,
  },
  ...extra,
});

const paidRecord = (extra = {}) => ({
  _id: RECORD_ID,
  student: STUDENT_ID,
  request: REQUEST_ID,
  option: SETTLEMENT_OPTIONS.PAY_NOW,
  method: PAYMENT_METHODS.WALLET,
  amount: 2400,
  status: FINANCIAL_RECORD_STATUS.PAID,
  transactionRef: 'WAL-3F9A1C2B7D4E',
  paidAt: new Date('2026-11-13T18:00:00Z'),
  createdAt: new Date('2026-11-13T18:00:00Z'),
  reversal: null,
  ...extra,
});

const deferredRecord = (extra = {}) => ({
  _id: RECORD_ID,
  student: STUDENT_ID,
  request: REQUEST_ID,
  option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
  method: null,
  amount: 2400,
  status: FINANCIAL_RECORD_STATUS.DEFERRED,
  deferredChargeRef: 'DEF-0A1B2C3D4E5F',
  installment: { label: 'Spring 2027 installment', dueDate: new Date('2027-02-01T00:00:00Z') },
  createdAt: new Date('2026-11-10T09:30:00Z'),
  reversal: null,
  ...extra,
});

const HUMA_LECTURE = { courseCode: 'HUMA 201', offering: 'offering-huma', slotId: 'slot-huma-lecture' };
const HUMA_TUTORIAL = { courseCode: 'HUMA 201', offering: 'offering-huma', slotId: 'slot-huma-tutorial' };
const draftSchedule = (status = 'draft', extra = {}) => ({
  _id: SCHEDULE_ID,
  status,
  seatsHeld: true,
  addedCourses: ['HUMA 201', 'CSEN 501'],
  entries: [HUMA_LECTURE, HUMA_TUTORIAL, { courseCode: 'CSEN 501', offering: 'offering-csen', slotId: 'slot-csen' }],
  ...extra,
});

// The details read that ends every successful reversal (getReversibleRequest), after the transaction's reads.
const detailsAfter = (requestStatus, record, schedule) => {
  ExtraHoursRequest.findOne.mockReturnValueOnce(
    chain(
      settledRequest(requestStatus, {
        student: { _id: STUDENT_ID, studentId: '64-10001', user: { fullName: 'Tarek Wael' } },
      }),
    ),
  );
  FinancialRecord.findOne.mockReturnValueOnce(chain(record));
  AdvisingSchedule.findOne.mockReturnValueOnce(chain(schedule));
};

beforeEach(() => {
  vi.clearAllMocks();
  ExtraHoursRequest.findOne.mockReset();
  FinancialRecord.findOne.mockReset();
  AdvisingSchedule.findOne.mockReset();
  Student.findById.mockReturnValue(chain({ _id: STUDENT_ID, user: STUDENT_USER_ID }));
  AdvisingSchedule.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe('who may reverse a settlement (REQ-102)', () => {
  it('needs a login', async () => {
    const res = await request(app).get(BASE);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT, ROLES.ADVISOR])(
    'refuses %s',
    async (role) => {
      const res = await request(app)
        .post(`${URL}/reverse`)
        .set('Authorization', loginAs(role))
        .send({ reason: 'x' });
      expect(res.status).toBe(403);
      expect(ExtraHoursRequest.findOne).not.toHaveBeenCalled();
    },
  );

  it('lets the Administrator in as well as the Coordinator', async () => {
    ExtraHoursRequest.find.mockReturnValue(chain([]));
    ExtraHoursRequest.countDocuments.mockResolvedValue(0);
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(200);
  });
});

describe('GET /api/extra-hours-reversals', () => {
  it('lists paid, deferred, refunded and cancelled requests with the action each one allows', async () => {
    ExtraHoursRequest.find.mockReturnValue(
      chain([
        settledRequest(SETTLEMENT_STATUS.PAID, {
          student: { _id: STUDENT_ID, studentId: '64-10001', user: { fullName: 'Tarek Wael' } },
        }),
        settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT),
        settledRequest(SETTLEMENT_STATUS.REFUNDED),
      ]),
    );
    ExtraHoursRequest.countDocuments.mockResolvedValue(3);
    const res = await request(app).get(BASE).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(ExtraHoursRequest.find).toHaveBeenCalledWith({
      status: 'approved',
      'settlement.status': {
        $in: ['paid', 'deferred_to_next_installment', 'refunded', 'cancelled'],
      },
    });
    const { items, meta } = res.body.data;
    expect(meta).toEqual({ page: 1, limit: 20, total: 3, pages: 1 });
    expect(items[0]).toMatchObject({
      id: String(REQUEST_ID),
      student: { fullName: 'Tarek Wael', studentId: '64-10001' },
      term: { academicYear: '2026/2027', season: 'Winter' },
      courseCodes: ['HUMA 201', 'CSEN 601'],
      totalCost: 2400,
      settlement: { status: 'paid' },
      action: 'refund',
    });
    expect(items.map((item) => item.action)).toEqual(['refund', 'cancel_charge', null]);
  });

  it('filters by settlement status and the start of the student ID', async () => {
    Student.find.mockReturnValue(chain([{ _id: STUDENT_ID }]));
    ExtraHoursRequest.find.mockReturnValue(chain([]));
    ExtraHoursRequest.countDocuments.mockResolvedValue(0);
    const res = await request(app)
      .get(`${BASE}?status=refunded&studentId=64-1`)
      .set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(Student.find).toHaveBeenCalledWith({ studentId: { $regex: '^64-1' } }, '_id');
    expect(ExtraHoursRequest.find).toHaveBeenCalledWith({
      status: 'approved',
      'settlement.status': 'refunded',
      student: { $in: [STUDENT_ID] },
    });
  });

  it('refuses an unknown status or a bad student ID', async () => {
    const bad = await request(app)
      .get(`${BASE}?status=awaiting_payment_choice`)
      .set('Authorization', asCoordinator());
    expect(bad.status).toBe(400);
    const letters = await request(app)
      .get(`${BASE}?studentId=abc`)
      .set('Authorization', asCoordinator());
    expect(letters.status).toBe(400);
  });
});

describe('GET /api/extra-hours-reversals/:id', () => {
  it('shows a paid request with its record, the refund action and the courses an unprocessed schedule loses', async () => {
    detailsAfter(SETTLEMENT_STATUS.PAID, paidRecord(), draftSchedule());
    const res = await request(app).get(URL).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: String(REQUEST_ID),
      student: { fullName: 'Tarek Wael', studentId: '64-10001' },
      totalCost: 2400,
      action: 'refund',
      canReverse: true,
      record: {
        status: 'paid',
        method: 'wallet',
        transactionRef: 'WAL-3F9A1C2B7D4E',
        reversal: null,
      },
      schedule: { status: 'draft', applied: false, courses: ['HUMA 201'] },
    });
  });

  it('says a processed schedule is applied and is left alone', async () => {
    detailsAfter(
      SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
      deferredRecord(),
      draftSchedule('processed'),
    );
    const res = await request(app).get(URL).set('Authorization', asCoordinator());
    expect(res.body.data).toMatchObject({
      action: 'cancel_charge',
      schedule: { status: 'processed', applied: true },
    });
  });

  it('shows a refunded request with its reversal and no action', async () => {
    detailsAfter(
      SETTLEMENT_STATUS.REFUNDED,
      paidRecord({
        status: FINANCIAL_RECORD_STATUS.REFUNDED,
        reversal: {
          by: { fullName: 'Coordinator' },
          at: new Date('2026-11-20T10:00:00Z'),
          reason: 'Course dropped',
          walletTransaction: CREDIT_ID,
        },
      }),
      null,
    );
    const res = await request(app).get(URL).set('Authorization', asCoordinator());
    expect(res.body.data).toMatchObject({
      action: null,
      canReverse: false,
      schedule: null,
      record: {
        status: 'refunded',
        reversal: {
          by: 'Coordinator',
          reason: 'Course dropped',
          walletTransaction: String(CREDIT_ID),
        },
      },
    });
  });

  it('answers 404 for a request that is not paid, deferred or reversed', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(null));
    const res = await request(app).get(URL).set('Authorization', asCoordinator());
    expect(res.status).toBe(404);
    expect(ExtraHoursRequest.findOne).toHaveBeenCalledWith({
      _id: String(REQUEST_ID),
      status: 'approved',
      'settlement.status': {
        $in: ['paid', 'deferred_to_next_installment', 'refunded', 'cancelled'],
      },
    });
  });

  it('answers 400 for a bad id', async () => {
    const res = await request(app).get(`${BASE}/nope`).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });
});

describe('POST /api/extra-hours-reversals/:id/reverse', () => {
  const reverse = (body = { reason: '  Student dropped HUMA 201 before the term  ' }) =>
    request(app).post(`${URL}/reverse`).set('Authorization', asCoordinator()).send(body);

  it('refunds a paid request to the wallet in one transaction and keeps the reversal', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    Wallet.findOneAndUpdate.mockResolvedValue({ balance: 3200 });
    WalletTransaction.create.mockResolvedValue([{ _id: CREDIT_ID }]);
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(paidRecord({ status: FINANCIAL_RECORD_STATUS.REFUNDED })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(draftSchedule()));
    detailsAfter(SETTLEMENT_STATUS.REFUNDED, paidRecord({ status: 'refunded' }), draftSchedule());

    const res = await reverse();

    expect(res.status).toBe(200);
    expect(Wallet.findOneAndUpdate).toHaveBeenCalledWith(
      { student: STUDENT_ID },
      { $inc: { balance: 2400 } },
      expect.objectContaining({ upsert: true }),
    );
    expect(WalletTransaction.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          student: STUDENT_ID,
          type: WALLET_TRANSACTION_TYPES.CREDIT,
          amount: 2400,
          balanceAfter: 3200,
          description: 'Refund of extra hours payment, Winter 2026/2027',
          related: { kind: 'FinancialRecord', id: RECORD_ID },
        }),
      ],
      expect.anything(),
    );
    // only a paid record with no reversal yet can be refunded, so it is never refunded twice; it is claimed before
    // the wallet is credited, and the credit is linked to it afterwards
    expect(FinancialRecord.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: RECORD_ID, status: 'paid', reversal: null },
      {
        $set: {
          status: 'refunded',
          reversal: {
            by: USER_ID,
            at: expect.any(Date),
            reason: 'Student dropped HUMA 201 before the term',
            walletTransaction: null,
          },
        },
      },
      expect.anything(),
    );
    expect(FinancialRecord.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      Wallet.findOneAndUpdate.mock.invocationCallOrder[0],
    );
    expect(FinancialRecord.updateOne).toHaveBeenCalledWith(
      { _id: RECORD_ID },
      { $set: { 'reversal.walletTransaction': CREDIT_ID } },
      expect.anything(),
    );
    expect(ExtraHoursRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'approved', 'settlement.status': 'paid' },
      {
        $set: { 'settlement.status': 'refunded' },
        $push: {
          history: {
            status: 'refunded',
            by: USER_ID,
            at: expect.any(Date),
            note: 'Student dropped HUMA 201 before the term',
          },
        },
      },
      expect.anything(),
    );
    // the unapplied schedule additions are removed: only the request's courses
    // ... from the slots and from the added courses, and their seats are given back (REQ-076)
    expect(AdvisingSchedule.updateOne).toHaveBeenCalledWith(
      { _id: SCHEDULE_ID, status: 'draft' },
      {
        $pull: { entries: { courseCode: { $in: ['HUMA 201'] } }, addedCourses: { $in: ['HUMA 201'] } },
        $set: { updatedBy: USER_ID },
      },
      expect.anything(),
    );
    expect(applySeatChanges).toHaveBeenCalledWith(
      { added: [], removed: [HUMA_LECTURE, HUMA_TUTORIAL] },
      expect.any(Function),
      null,
    );
    // a draft is not shown to the student, so no slot-change request can be open on it
    expect(SlotChangeRequest.updateMany).not.toHaveBeenCalled();
    expect(res.body.data.removedCourses).toEqual(['HUMA 201']);
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith('payment.refunded', {
      users: [STUDENT_USER_ID],
      actor: USER_ID,
      requestId: RECORD_ID,
      amount: 2400,
      note: 'Student dropped HUMA 201 before the term',
    });
  });

  // Sets up a successful refund whose schedule read returns `schedule`.
  const refundWith = (schedule) => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    Wallet.findOneAndUpdate.mockResolvedValue({ balance: 3200 });
    WalletTransaction.create.mockResolvedValue([{ _id: CREDIT_ID }]);
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(paidRecord({ status: FINANCIAL_RECORD_STATUS.REFUNDED })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(schedule));
    detailsAfter(SETTLEMENT_STATUS.REFUNDED, paidRecord({ status: 'refunded' }), schedule);
  };

  it('on a schedule the student is reviewing, closes their pending slot-change requests for the removed courses', async () => {
    refundWith(draftSchedule('ready_for_review'));

    const res = await reverse();

    expect(res.status).toBe(200);
    expect(AdvisingSchedule.updateOne).toHaveBeenCalledWith(
      { _id: SCHEDULE_ID, status: 'ready_for_review' },
      expect.anything(),
      expect.anything(),
    );
    expect(SlotChangeRequest.updateMany).toHaveBeenCalledWith(
      { advisingSchedule: SCHEDULE_ID, status: 'pending', courseCode: { $in: ['HUMA 201'] } },
      {
        $set: { status: 'withdrawn' },
        $push: {
          history: {
            status: 'withdrawn',
            by: USER_ID,
            at: expect.any(Date),
            note: expect.stringContaining('refunded or cancelled'),
          },
        },
      },
      expect.anything(),
    );
  });

  it('gives no seats back for a schedule that never held any (saved before REQ-076)', async () => {
    refundWith(draftSchedule('draft', { seatsHeld: false }));

    await reverse();

    expect(applySeatChanges).toHaveBeenCalledWith({ added: [], removed: [] }, expect.any(Function), null);
    expect(AdvisingSchedule.updateOne).toHaveBeenCalledTimes(1);
  });

  it('removes a course that was added but has no slots yet', async () => {
    refundWith(draftSchedule('draft', { entries: [], addedCourses: ['HUMA 201'] }));

    const res = await reverse();

    expect(AdvisingSchedule.updateOne).toHaveBeenCalledWith(
      { _id: SCHEDULE_ID, status: 'draft' },
      { $pull: { addedCourses: { $in: ['HUMA 201'] } }, $set: { updatedBy: USER_ID } },
      expect.anything(),
    );
    expect(res.body.data.removedCourses).toEqual(['HUMA 201']);
  });

  it('409 when the schedule changed while the refund was being saved', async () => {
    refundWith(draftSchedule());
    AdvisingSchedule.updateOne.mockResolvedValue({ modifiedCount: 0 });

    const res = await reverse();

    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('cancels a deferred charge without crediting the wallet', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(
      chain(settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(deferredRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(deferredRecord({ status: FINANCIAL_RECORD_STATUS.CANCELLED })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(null)); // no unprocessed schedule
    detailsAfter(SETTLEMENT_STATUS.CANCELLED, deferredRecord({ status: 'cancelled' }), null);

    const res = await reverse({ reason: 'Request cancelled by the faculty' });

    expect(res.status).toBe(200);
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    expect(WalletTransaction.create).not.toHaveBeenCalled();
    expect(FinancialRecord.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: RECORD_ID, status: 'deferred', reversal: null },
      {
        $set: {
          status: 'cancelled',
          reversal: {
            by: USER_ID,
            at: expect.any(Date),
            reason: 'Request cancelled by the faculty',
          },
        },
      },
      expect.anything(),
    );
    expect(ExtraHoursRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'approved', 'settlement.status': 'deferred_to_next_installment' },
      expect.objectContaining({ $set: { 'settlement.status': 'cancelled' } }),
      expect.anything(),
    );
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
    expect(res.body.data.removedCourses).toEqual([]);
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith('payment.deferralCancelled', {
      users: [STUDENT_USER_ID],
      actor: USER_ID,
      requestId: RECORD_ID,
      amount: 2400,
      note: 'Request cancelled by the faculty',
    });
  });

  it('leaves a processed schedule alone: it only looks among draft and ready-for-review schedules', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    Wallet.findOneAndUpdate.mockResolvedValue({ balance: 2400 });
    WalletTransaction.create.mockResolvedValue([{ _id: CREDIT_ID }]);
    FinancialRecord.findOneAndUpdate.mockReturnValue(chain(paidRecord({ status: 'refunded' })));
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(null));
    detailsAfter(
      SETTLEMENT_STATUS.REFUNDED,
      paidRecord({ status: 'refunded' }),
      draftSchedule('processed'),
    );

    const res = await reverse();
    expect(res.status).toBe(200);
    expect(AdvisingSchedule.findOne.mock.calls[0][0]).toEqual({
      student: STUDENT_ID,
      term: String(TERM._id),
      status: { $in: ['draft', 'ready_for_review'] },
    });
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
  });

  it.each([
    [SETTLEMENT_STATUS.REFUNDED, 'This payment was already refunded. It cannot be refunded twice'],
    [SETTLEMENT_STATUS.CANCELLED, 'This deferred charge was already cancelled'],
    [
      SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      'Only a paid or deferred request can be refunded or cancelled (this one is awaiting payment choice)',
    ],
  ])('refuses a request that is %s (409)', async (status, message) => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(status)));
    const res = await reverse();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(message);
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    expect(FinancialRecord.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a second refund at the same moment: the record is no longer paid, the wallet is not touched', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(chain(null));

    const res = await reverse();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already refunded/);
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    expect(WalletTransaction.create).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('still answers 200 when the workflow update or the notification fails after the save', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    ExtraHoursRequest.findOne.mockReturnValueOnce(
      chain(settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(deferredRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(deferredRecord({ status: FINANCIAL_RECORD_STATUS.CANCELLED })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(null));
    detailsAfter(SETTLEMENT_STATUS.CANCELLED, deferredRecord({ status: 'cancelled' }), null);
    recomputeWorkflowState.mockRejectedValueOnce(new Error('workflow down'));
    Student.findById.mockReturnValueOnce({
      lean: vi.fn(async () => {
        throw new Error('database down');
      }),
    });

    const res = await reverse({ reason: 'Request cancelled by the faculty' });
    expect(res.status).toBe(200);
    expect(res.body.data.settlement.status).toBe('cancelled');
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it('refuses when the request changed meanwhile', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(
      chain(settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(deferredRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(deferredRecord({ status: 'cancelled' })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));

    const res = await reverse();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'This request changed meanwhile. Reload it to see where it stands',
    );
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
  });

  it('refuses when the record that settled the request is missing', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(null));
    const res = await reverse();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('The payment or deferred charge of this request was not found');
  });

  it('answers 404 for a request that is not approved', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(null));
    const res = await reverse();
    expect(res.status).toBe(404);
  });

  it.each([{}, { reason: '   ' }, { reason: 'x'.repeat(501) }])(
    'requires a reason of 1 to 500 characters (%o)',
    async (body) => {
      const res = await reverse(body);
      expect(res.status).toBe(400);
      expect(ExtraHoursRequest.findOne).not.toHaveBeenCalled();
    },
  );
});
