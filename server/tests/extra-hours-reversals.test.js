import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../src/models/FinancialRecord.js';
import CancellationRequest from '../src/models/CancellationRequest.js';
import Wallet from '../src/models/Wallet.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import { applySeatChanges } from '../src/services/advisingSeats.js';
import { getMySettlement } from '../src/services/settlement.service.js';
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

// REQ-102 (option two, chosen by the PM): an advising student asks to cancel a paid or deferred extra-hours request;
// the Coordinator or Administrator approves it (refund to the wallet or a cancelled deferred charge, revoking the hours
// and the unapplied schedule courses) or rejects it with a note. The models and helpers are mocked, so no database is
// needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({
  default: { find: vi.fn(), findById: vi.fn(), findOne: vi.fn() },
}));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/FinancialRecord.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/CancellationRequest.js', () => ({
  default: {
    find: vi.fn(),
    countDocuments: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    create: vi.fn(),
  },
}));
vi.mock('../src/models/Wallet.js', () => ({ default: { findOneAndUpdate: vi.fn() } }));
vi.mock('../src/models/WalletTransaction.js', () => ({ default: { create: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/SlotChangeRequest.js', () => ({ default: { updateMany: vi.fn() } }));
vi.mock('../src/services/advisingSeats.js', () => ({
  applySeatChanges: vi.fn(),
  heldEntries: (schedule, entries = schedule?.entries ?? []) =>
    schedule?.seatsHeld ? entries : [],
}));
// the student's endpoints reply with their settlement page (tested in my-extra-hours-settlement.test.js)
vi.mock('../src/services/settlement.service.js', async (original) => ({
  ...(await original()),
  getMySettlement: vi.fn(async () => ({ id: 'settlement-page' })),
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
const CANCEL_ID = id(0xc01);
const TERM = { _id: id(0x101), academicYear: '2026/2027', season: 'Winter' };
const URL = `${BASE}/${CANCEL_ID}`;
const STUDENT_REASON = 'I dropped HUMA 201 before the term';

// A query chain: every builder method returns the chain, and lean() resolves to `value`.
const chain = (value) => {
  const query = {};
  ['select', 'sort', 'populate', 'skip', 'limit'].forEach((method) => {
    query[method] = vi.fn(() => query);
  });
  query.lean = vi.fn(async () => value);
  return query;
};

const loginAs = (role, userId = USER_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: userId, role, isActive: true });
  return `Bearer ${signToken({ _id: userId, email: 'x@guc.edu.eg', fullName: 'X', role })}`;
};
const asCoordinator = () => loginAs(ROLES.COORDINATOR);
const asStudent = () => loginAs(ROLES.ADVISING_STUDENT, STUDENT_USER_ID);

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

const HUMA_LECTURE = {
  courseCode: 'HUMA 201',
  offering: 'offering-huma',
  slotId: 'slot-huma-lecture',
};
const HUMA_TUTORIAL = {
  courseCode: 'HUMA 201',
  offering: 'offering-huma',
  slotId: 'slot-huma-tutorial',
};
const draftSchedule = (status = 'draft', extra = {}) => ({
  _id: SCHEDULE_ID,
  status,
  seatsHeld: true,
  addedCourses: ['HUMA 201', 'CSEN 501'],
  entries: [
    HUMA_LECTURE,
    HUMA_TUTORIAL,
    { courseCode: 'CSEN 501', offering: 'offering-csen', slotId: 'slot-csen' },
  ],
  ...extra,
});

const populatedStudent = {
  _id: STUDENT_ID,
  studentId: '64-10001',
  user: { fullName: 'Tarek Wael' },
};

// A cancellation request as the database returns it, before or after populate.
const cancellation = (status = 'pending', extra = {}) => ({
  _id: CANCEL_ID,
  student: STUDENT_ID,
  request: REQUEST_ID,
  financialRecord: RECORD_ID,
  reason: STUDENT_REASON,
  requestedBy: STUDENT_USER_ID,
  status,
  history: [
    {
      action: 'requested',
      by: { fullName: 'Tarek Wael' },
      at: new Date('2026-11-20T09:00:00Z'),
      note: STUDENT_REASON,
    },
  ],
  createdAt: new Date('2026-11-20T09:00:00Z'),
  ...extra,
});

// The details read (getCancellationRequest) that ends GET /:id and every decision.
const detailsAfter = (status, requestStatus, record, schedule) => {
  CancellationRequest.findById.mockReturnValueOnce(
    chain(
      cancellation(status, {
        student: populatedStudent,
        request: settledRequest(requestStatus),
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
  CancellationRequest.findById.mockReset();
  CancellationRequest.findOneAndUpdate.mockReset();
  Student.findById.mockReturnValue(chain({ _id: STUDENT_ID, user: STUDENT_USER_ID }));
  Student.findOne.mockReturnValue(
    chain({ ...populatedStudent, user: { _id: STUDENT_USER_ID, fullName: 'Tarek Wael' } }),
  );
  AdvisingSchedule.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

// ---------------------------------------------------------------------------------------------------------------
// The advising student asks, or withdraws
// ---------------------------------------------------------------------------------------------------------------

describe('POST /api/my-extra-hours/requests/:id/cancellation (REQ-102)', () => {
  const ask = (body = { reason: `  ${STUDENT_REASON}  ` }) =>
    request(app)
      .post(`/api/my-extra-hours/requests/${REQUEST_ID}/cancellation`)
      .set('Authorization', asStudent())
      .send(body);

  it('records a pending request with the reason, tells the Coordinators and replies with the settlement page', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    CancellationRequest.create.mockResolvedValue({ _id: CANCEL_ID });

    const res = await ask();

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ id: 'settlement-page' });
    expect(ExtraHoursRequest.findOne).toHaveBeenCalledWith(
      { _id: String(REQUEST_ID), student: STUDENT_ID, status: 'approved' },
      'settlement',
    );
    // the record must still be unreversed
    expect(FinancialRecord.findOne).toHaveBeenCalledWith(
      { _id: RECORD_ID, request: REQUEST_ID, reversal: null },
      '_id amount',
    );
    expect(CancellationRequest.create).toHaveBeenCalledWith({
      student: STUDENT_ID,
      request: REQUEST_ID,
      financialRecord: RECORD_ID,
      reason: STUDENT_REASON,
      requestedBy: STUDENT_USER_ID,
      history: [
        { action: 'requested', by: STUDENT_USER_ID, at: expect.any(Date), note: STUDENT_REASON },
      ],
    });
    expect(notifyEvent).toHaveBeenCalledWith('reversal.requested', {
      actor: STUDENT_USER_ID,
      requestId: RECORD_ID,
      studentName: 'Tarek Wael',
      refund: true,
      note: STUDENT_REASON,
    });
    expect(getMySettlement).toHaveBeenCalledWith(STUDENT_USER_ID, String(REQUEST_ID));
  });

  it('says a deferred charge would be removed, not refunded', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(
      chain(settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(deferredRecord()));
    CancellationRequest.create.mockResolvedValue({ _id: CANCEL_ID });

    await ask();
    expect(notifyEvent).toHaveBeenCalledWith(
      'reversal.requested',
      expect.objectContaining({ refund: false }),
    );
  });

  it('409 while another request for it waits for a decision (one pending at a time)', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    CancellationRequest.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));

    const res = await ask();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already asked to cancel this request/);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it.each([
    [SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, /Only a paid or deferred request can be cancelled/],
    [SETTLEMENT_STATUS.REFUNDED, /already refunded/],
    [SETTLEMENT_STATUS.CANCELLED, /already cancelled/],
  ])('409 for a request that is %s', async (status, message) => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(status)));
    const res = await ask();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(message);
    expect(CancellationRequest.create).not.toHaveBeenCalled();
  });

  it('409 when the payment was already reversed', async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(null));
    const res = await ask();
    expect(res.status).toBe(409);
  });

  it("404 for another student's or an unapproved request", async () => {
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(null));
    const res = await ask();
    expect(res.status).toBe(404);
  });

  it.each([{}, { reason: '   ' }, { reason: 'x'.repeat(501) }])(
    'requires a reason (%o)',
    async (body) => {
      const res = await ask(body);
      expect(res.status).toBe(400);
      expect(ExtraHoursRequest.findOne).not.toHaveBeenCalled();
    },
  );

  it('is only for the advising student', async () => {
    const res = await request(app)
      .post(`/api/my-extra-hours/requests/${REQUEST_ID}/cancellation`)
      .set('Authorization', asCoordinator())
      .send({ reason: 'x' });
    expect(res.status).toBe(403);
  });
});

describe('POST /api/my-extra-hours/requests/:id/cancellation/withdraw (REQ-102)', () => {
  const withdraw = () =>
    request(app)
      .post(`/api/my-extra-hours/requests/${REQUEST_ID}/cancellation/withdraw`)
      .set('Authorization', asStudent())
      .send({});

  it('withdraws only the pending request and keeps it in the history', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('withdrawn')));
    const res = await withdraw();
    expect(res.status).toBe(200);
    expect(CancellationRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { request: String(REQUEST_ID), student: STUDENT_ID, status: 'pending' },
      {
        $set: { status: 'withdrawn', decidedAt: expect.any(Date) },
        $push: { history: { action: 'withdrawn', by: STUDENT_USER_ID, at: expect.any(Date) } },
      },
      { returnDocument: 'after' },
    );
  });

  it('409 when nothing is pending (decided meanwhile)', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(null));
    const res = await withdraw();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/no waiting cancellation request/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The Coordinator and the Administrator
// ---------------------------------------------------------------------------------------------------------------

describe('who may decide (REQ-102)', () => {
  it('needs a login', async () => {
    const res = await request(app).get(BASE);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT, ROLES.ADVISOR])(
    'refuses %s',
    async (role) => {
      const res = await request(app)
        .post(`${URL}/approve`)
        .set('Authorization', loginAs(role))
        .send({});
      expect(res.status).toBe(403);
      expect(CancellationRequest.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it('lets the Administrator in as well as the Coordinator', async () => {
    CancellationRequest.find.mockReturnValue(chain([]));
    CancellationRequest.countDocuments.mockResolvedValue(0);
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(200);
  });

  it('has no direct refund any more: staff act only on a student request', async () => {
    const res = await request(app)
      .post(`${BASE}/${REQUEST_ID}/reverse`)
      .set('Authorization', asCoordinator())
      .send({ reason: 'x' });
    expect(res.status).toBe(404);
  });
});

describe('GET /api/extra-hours-reversals', () => {
  it('lists the requests newest first with the student, the courses and what approving does', async () => {
    CancellationRequest.find.mockReturnValue(
      chain([
        cancellation('pending', {
          student: populatedStudent,
          request: settledRequest(SETTLEMENT_STATUS.PAID),
        }),
        cancellation('rejected', {
          student: populatedStudent,
          request: settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT),
        }),
      ]),
    );
    CancellationRequest.countDocuments.mockResolvedValue(2);
    const res = await request(app).get(BASE).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(CancellationRequest.find).toHaveBeenCalledWith({});
    const { items, meta } = res.body.data;
    expect(meta).toEqual({ page: 1, limit: 20, total: 2, pages: 1 });
    expect(items[0]).toMatchObject({
      id: String(CANCEL_ID),
      status: 'pending',
      reason: STUDENT_REASON,
      student: { fullName: 'Tarek Wael', studentId: '64-10001' },
      term: { academicYear: '2026/2027', season: 'Winter' },
      courseCodes: ['HUMA 201', 'CSEN 601'],
      totalCost: 2400,
      settlement: { status: 'paid' },
      action: 'refund',
    });
    expect(items[1]).toMatchObject({ status: 'rejected', action: 'cancel_charge' });
  });

  it('filters by status and the start of the student ID', async () => {
    Student.find.mockReturnValue(chain([{ _id: STUDENT_ID }]));
    CancellationRequest.find.mockReturnValue(chain([]));
    CancellationRequest.countDocuments.mockResolvedValue(0);
    const res = await request(app)
      .get(`${BASE}?status=pending&studentId=64-1`)
      .set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(Student.find).toHaveBeenCalledWith({ studentId: { $regex: '^64-1' } }, '_id');
    expect(CancellationRequest.find).toHaveBeenCalledWith({
      status: 'pending',
      student: { $in: [STUDENT_ID] },
    });
  });

  it('refuses an unknown status or a bad student ID', async () => {
    const bad = await request(app).get(`${BASE}?status=paid`).set('Authorization', asCoordinator());
    expect(bad.status).toBe(400);
    const letters = await request(app)
      .get(`${BASE}?studentId=abc`)
      .set('Authorization', asCoordinator());
    expect(letters.status).toBe(400);
  });
});

describe('GET /api/extra-hours-reversals/:id', () => {
  it("shows a pending request with the student's reason, the payment and the courses approving removes", async () => {
    detailsAfter('pending', SETTLEMENT_STATUS.PAID, paidRecord(), draftSchedule());
    const res = await request(app).get(URL).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: String(CANCEL_ID),
      status: 'pending',
      reason: STUDENT_REASON,
      student: { fullName: 'Tarek Wael', studentId: '64-10001' },
      history: [{ action: 'requested', by: 'Tarek Wael', note: STUDENT_REASON }],
      request: { id: String(REQUEST_ID), totalCost: 2400, settlement: { status: 'paid' } },
      action: 'refund',
      canDecide: true,
      record: {
        status: 'paid',
        method: 'wallet',
        transactionRef: 'WAL-3F9A1C2B7D4E',
        reversal: null,
      },
      schedule: { status: 'draft', applied: false, courses: ['HUMA 201'] },
    });
  });

  it('names each course from the catalogue, and gives null for a course that is not loaded', async () => {
    const withNames = settledRequest(SETTLEMENT_STATUS.PAID);
    withNames.courses = [
      { ...withNames.courses[0], course: { name: 'Humanities II' } },
      withNames.courses[1],
    ];
    CancellationRequest.findById.mockReturnValueOnce(
      chain(cancellation('pending', { student: populatedStudent, request: withNames })),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(draftSchedule()));
    const res = await request(app).get(URL).set('Authorization', asCoordinator());
    expect(res.body.data.request.courses.map((c) => [c.courseCode, c.courseName])).toEqual([
      ['HUMA 201', 'Humanities II'],
      ['CSEN 601', null],
    ]);
  });

  it('says a processed schedule is applied and left alone', async () => {
    detailsAfter(
      'pending',
      SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
      deferredRecord(),
      draftSchedule('processed'),
    );
    const res = await request(app).get(URL).set('Authorization', asCoordinator());
    expect(res.body.data).toMatchObject({
      action: 'cancel_charge',
      canDecide: true,
      schedule: { status: 'processed', applied: true },
    });
  });

  it('shows an approved request with its reversal, and it cannot be decided again', async () => {
    detailsAfter(
      'approved',
      SETTLEMENT_STATUS.REFUNDED,
      paidRecord({
        status: FINANCIAL_RECORD_STATUS.REFUNDED,
        reversal: {
          by: { fullName: 'Coordinator' },
          at: new Date('2026-11-20T10:00:00Z'),
          reason: STUDENT_REASON,
          walletTransaction: CREDIT_ID,
        },
      }),
      null,
    );
    const res = await request(app).get(URL).set('Authorization', asCoordinator());
    expect(res.body.data).toMatchObject({
      status: 'approved',
      action: null,
      canDecide: false,
      record: {
        status: 'refunded',
        reversal: { by: 'Coordinator', walletTransaction: String(CREDIT_ID) },
      },
    });
  });

  it('404 for an unknown request, 400 for a bad id', async () => {
    CancellationRequest.findById.mockReturnValueOnce(chain(null));
    const missing = await request(app).get(URL).set('Authorization', asCoordinator());
    expect(missing.status).toBe(404);
    const bad = await request(app).get(`${BASE}/nope`).set('Authorization', asCoordinator());
    expect(bad.status).toBe(400);
  });
});

describe('POST /api/extra-hours-reversals/:id/approve', () => {
  const approve = (body = { note: '  Approved by the finance office  ' }) =>
    request(app).post(`${URL}/approve`).set('Authorization', asCoordinator()).send(body);

  // Claims the pending request, then a refund whose schedule read returns `schedule`.
  const refundWith = (schedule) => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('approved')));
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    Wallet.findOneAndUpdate.mockResolvedValue({ balance: 3200 });
    WalletTransaction.create.mockResolvedValue([{ _id: CREDIT_ID }]);
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(paidRecord({ status: FINANCIAL_RECORD_STATUS.REFUNDED })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(schedule));
    detailsAfter(
      'approved',
      SETTLEMENT_STATUS.REFUNDED,
      paidRecord({ status: 'refunded' }),
      schedule,
    );
  };

  it('claims the request and refunds the payment to the wallet in one transaction, keeping the history', async () => {
    refundWith(draftSchedule());

    const res = await approve();

    expect(res.status).toBe(200);
    // the request is claimed first, only while pending (a withdrawal or another decision cannot also win)
    expect(CancellationRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: String(CANCEL_ID), status: 'pending' },
      {
        $set: {
          status: 'approved',
          decidedBy: USER_ID,
          decidedAt: expect.any(Date),
          decisionNote: 'Approved by the finance office',
        },
        $push: {
          history: {
            action: 'approved',
            by: USER_ID,
            at: expect.any(Date),
            note: 'Approved by the finance office',
          },
        },
      },
      expect.objectContaining({ returnDocument: 'after' }),
    );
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
    // the wallet is credited, and the credit is linked to it afterwards. The student's reason is kept.
    expect(FinancialRecord.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: RECORD_ID, status: 'paid', reversal: null },
      {
        $set: {
          status: 'refunded',
          reversal: {
            by: USER_ID,
            at: expect.any(Date),
            reason: STUDENT_REASON,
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
            note: `Cancelled at the student's request: ${STUDENT_REASON} Staff note: Approved by the finance office`,
          },
        },
      },
      expect.anything(),
    );
    // the unapplied schedule additions are removed: only the request's courses, from the slots and the added
    // courses, and their seats are given back (REQ-076)
    expect(AdvisingSchedule.updateOne).toHaveBeenCalledWith(
      { _id: SCHEDULE_ID, status: 'draft' },
      {
        $pull: {
          entries: { courseCode: { $in: ['HUMA 201'] } },
          addedCourses: { $in: ['HUMA 201'] },
        },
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
      note: 'Approved by the finance office',
    });
  });

  it('does not need a note', async () => {
    refundWith(null);
    const res = await approve({});
    expect(res.status).toBe(200);
    expect(ExtraHoursRequest.findOneAndUpdate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        $push: {
          history: expect.objectContaining({
            note: `Cancelled at the student's request: ${STUDENT_REASON}`,
          }),
        },
      }),
      expect.anything(),
    );
  });

  it('on a schedule the student is reviewing, closes their pending slot-change requests for the removed courses', async () => {
    refundWith(draftSchedule('ready_for_review'));

    const res = await approve();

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
    await approve();
    expect(applySeatChanges).toHaveBeenCalledWith(
      { added: [], removed: [] },
      expect.any(Function),
      null,
    );
    expect(AdvisingSchedule.updateOne).toHaveBeenCalledTimes(1);
  });

  it('removes a course that was added but has no slots yet', async () => {
    refundWith(draftSchedule('draft', { entries: [], addedCourses: ['HUMA 201'] }));
    const res = await approve();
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
    const res = await approve();
    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('cancels a deferred charge without crediting the wallet', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('approved')));
    ExtraHoursRequest.findOne.mockReturnValueOnce(
      chain(settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(deferredRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(deferredRecord({ status: FINANCIAL_RECORD_STATUS.CANCELLED })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(null)); // no unprocessed schedule
    detailsAfter(
      'approved',
      SETTLEMENT_STATUS.CANCELLED,
      deferredRecord({ status: 'cancelled' }),
      null,
    );

    const res = await approve({ note: 'Removed from your Spring installment' });

    expect(res.status).toBe(200);
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    expect(WalletTransaction.create).not.toHaveBeenCalled();
    expect(FinancialRecord.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: RECORD_ID, status: 'deferred', reversal: null },
      {
        $set: {
          status: 'cancelled',
          reversal: { by: USER_ID, at: expect.any(Date), reason: STUDENT_REASON },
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
      note: 'Removed from your Spring installment',
    });
  });

  it('leaves a processed schedule alone: it only looks among draft and ready-for-review schedules', async () => {
    refundWith(null);
    const res = await approve();
    expect(res.status).toBe(200);
    expect(AdvisingSchedule.findOne.mock.calls[0][0]).toEqual({
      student: STUDENT_ID,
      term: String(TERM._id),
      status: { $in: ['draft', 'ready_for_review'] },
    });
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
  });

  it.each([
    ['withdrawn', 'This cancellation request was already withdrawn'],
    ['approved', 'This cancellation request was already approved'],
    ['rejected', 'This cancellation request was already rejected'],
  ])(
    '409 when the request is no longer pending (%s), and nothing is reversed',
    async (status, message) => {
      CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(null));
      CancellationRequest.findById.mockReturnValueOnce(chain({ status }));
      const res = await approve();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(message);
      expect(ExtraHoursRequest.findOne).not.toHaveBeenCalled();
      expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it('404 for an unknown request', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(null));
    CancellationRequest.findById.mockReturnValueOnce(chain(null));
    const res = await approve();
    expect(res.status).toBe(404);
  });

  it.each([
    [SETTLEMENT_STATUS.REFUNDED, 'This payment was already refunded. It cannot be refunded twice'],
    [SETTLEMENT_STATUS.CANCELLED, 'This deferred charge was already cancelled'],
    [
      SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      'Only a paid or deferred request can be cancelled (this one is awaiting payment choice)',
    ],
  ])(
    '409 and nothing saved when the settlement is %s (the approval is rolled back)',
    async (status, message) => {
      CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('approved')));
      ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(status)));
      const res = await approve();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(message);
      expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
      expect(FinancialRecord.findOneAndUpdate).not.toHaveBeenCalled();
      expect(notifyEvent).not.toHaveBeenCalled();
    },
  );

  it('refuses a second refund at the same moment: the record is no longer paid, the wallet is not touched', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('approved')));
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(paidRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(chain(null));

    const res = await approve();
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
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('approved')));
    ExtraHoursRequest.findOne.mockReturnValueOnce(
      chain(settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(deferredRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(deferredRecord({ status: FINANCIAL_RECORD_STATUS.CANCELLED })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
    AdvisingSchedule.findOne.mockReturnValueOnce(chain(null));
    detailsAfter(
      'approved',
      SETTLEMENT_STATUS.CANCELLED,
      deferredRecord({ status: 'cancelled' }),
      null,
    );
    recomputeWorkflowState.mockRejectedValueOnce(new Error('workflow down'));
    Student.findById.mockReturnValueOnce({
      lean: vi.fn(async () => {
        throw new Error('database down');
      }),
    });

    const res = await approve();
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('approved');
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it('refuses when the extra-hours request changed meanwhile', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('approved')));
    ExtraHoursRequest.findOne.mockReturnValueOnce(
      chain(settledRequest(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)),
    );
    FinancialRecord.findOne.mockReturnValueOnce(chain(deferredRecord()));
    FinancialRecord.findOneAndUpdate.mockReturnValue(
      chain(deferredRecord({ status: 'cancelled' })),
    );
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));

    const res = await approve();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'This request changed meanwhile. Reload it to see where it stands',
    );
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
  });

  it('refuses when the record that settled the request is missing', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('approved')));
    ExtraHoursRequest.findOne.mockReturnValueOnce(chain(settledRequest(SETTLEMENT_STATUS.PAID)));
    FinancialRecord.findOne.mockReturnValueOnce(chain(null));
    const res = await approve();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('The payment or deferred charge of this request was not found');
  });

  it('refuses a note over 500 characters', async () => {
    const res = await approve({ note: 'x'.repeat(501) });
    expect(res.status).toBe(400);
    expect(CancellationRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('POST /api/extra-hours-reversals/:id/reject', () => {
  const reject = (body = { note: '  The term already started  ' }) =>
    request(app).post(`${URL}/reject`).set('Authorization', asCoordinator()).send(body);

  it('rejects with the note, changes nothing else and tells the student', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(cancellation('rejected')));
    detailsAfter('rejected', SETTLEMENT_STATUS.PAID, paidRecord(), null);

    const res = await reject();

    expect(res.status).toBe(200);
    expect(CancellationRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: String(CANCEL_ID), status: 'pending' },
      {
        $set: {
          status: 'rejected',
          decidedBy: USER_ID,
          decidedAt: expect.any(Date),
          decisionNote: 'The term already started',
        },
        $push: {
          history: {
            action: 'rejected',
            by: USER_ID,
            at: expect.any(Date),
            note: 'The term already started',
          },
        },
      },
      { returnDocument: 'after' },
    );
    expect(Wallet.findOneAndUpdate).not.toHaveBeenCalled();
    expect(FinancialRecord.findOneAndUpdate).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(notifyEvent).toHaveBeenCalledWith('reversal.rejected', {
      users: [STUDENT_USER_ID],
      actor: USER_ID,
      requestId: RECORD_ID,
      note: 'The term already started',
    });
    expect(res.body.data.status).toBe('rejected');
  });

  it('409 when it is no longer pending', async () => {
    CancellationRequest.findOneAndUpdate.mockReturnValueOnce(chain(null));
    CancellationRequest.findById.mockReturnValueOnce(chain({ status: 'withdrawn' }));
    const res = await reject();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This cancellation request was already withdrawn');
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it.each([{}, { note: '   ' }, { note: 'x'.repeat(501) }])(
    'requires a note (%o)',
    async (body) => {
      const res = await reject(body);
      expect(res.status).toBe(400);
      expect(CancellationRequest.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );
});
