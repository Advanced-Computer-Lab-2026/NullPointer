import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../src/models/FinancialRecord.js';
import { signToken } from '../src/utils/jwt.js';
import {
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  ROLES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../src/config/constants.js';

// REQ-088: an advising student views their own Coordinator-approved extra-hours requests.
// REQ-097: and their payment and deferred-charge history.
// The models are mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), countDocuments: vi.fn() },
}));

vi.mock('../src/models/FinancialRecord.js', () => ({
  default: { find: vi.fn(), countDocuments: vi.fn() },
}));

const BASE = '/api/my-extra-hours';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const TERM = { _id: id(0x101), academicYear: '2026/2027', season: 'Winter' };
const REQUEST_ID = id(0x701);

// A query chain: every builder method returns the chain, and lean() resolves to `value`.
const chain = (value) => {
  const query = {};
  ['select', 'sort', 'populate', 'skip', 'limit'].forEach((method) => {
    query[method] = vi.fn(() => query);
  });
  query.lean = vi.fn(async () => value);
  return query;
};

// One approved request with a repeated and a new course, as the Coordinator approved it.
const approvedRequest = () => ({
  _id: REQUEST_ID,
  student: STUDENT_ID,
  term: TERM,
  status: EXTRA_HOURS_DECISION.APPROVED,
  courses: [
    { courseCode: 'CSEN 601', hours: 2, isRepeat: true, rate: 1000, subtotal: 2000 },
    { courseCode: 'DMET 502', hours: 1, isRepeat: false, rate: 800, subtotal: 800 },
  ],
  totalHours: 3,
  totalCost: 2800,
  decidedAt: new Date('2026-11-05T10:00:00Z'),
  responseNote: 'Approved for graduation',
  settlement: { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE },
  eligibility: [{ rule: 'Not on probation', passed: true }],
  history: [],
});

// Sets the logged-in user's role for the next requests.
const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@student.guc.edu.eg', fullName: 'X', role })}`;
};

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID }));
  ExtraHoursRequest.find.mockReturnValue(chain([approvedRequest()]));
  ExtraHoursRequest.countDocuments.mockResolvedValue(1);
  ExtraHoursRequest.findOne.mockReturnValue(chain(approvedRequest()));
  Course.find.mockReturnValue(
    chain([
      { code: 'CSEN 601', name: 'Software Engineering' },
      { code: 'DMET 502', name: 'Computer Graphics' },
    ]),
  );
});

describe('GET /api/my-extra-hours (REQ-088)', () => {
  it('needs a login', async () => {
    const res = await request(app).get(BASE);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'refuses a %s',
    async (role) => {
      const res = await request(app).get(BASE).set('Authorization', loginAs(role));
      expect(res.status).toBe(403);
      expect(ExtraHoursRequest.find).not.toHaveBeenCalled();
    },
  );

  it("lists only the student's own approved requests, newest first, with paging meta", async () => {
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));

    expect(res.status).toBe(200);
    expect(ExtraHoursRequest.find).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: EXTRA_HOURS_DECISION.APPROVED,
    });
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(res.body.data.items).toEqual([
      {
        _id: REQUEST_ID.toString(),
        term: { _id: TERM._id.toString(), academicYear: '2026/2027', season: 'Winter' },
        totalHours: 3,
        totalCost: 2800,
        decidedAt: '2026-11-05T10:00:00.000Z',
        settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      },
    ]);
  });

  it('does not send internal fields such as eligibility or history in the list', async () => {
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.body.data.items[0]).not.toHaveProperty('eligibility');
    expect(res.body.data.items[0]).not.toHaveProperty('history');
    expect(res.body.data.items[0]).not.toHaveProperty('courses');
  });

  it('returns an empty page when there are no approved requests', async () => {
    ExtraHoursRequest.find.mockReturnValue(chain([]));
    ExtraHoursRequest.countDocuments.mockResolvedValue(0);

    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
  });

  it('refuses a page or limit that is not a whole number in range', async () => {
    const token = loginAs(ROLES.ADVISING_STUDENT);
    for (const query of ['page=0', 'page=abc', 'limit=0', 'limit=101']) {
      const res = await request(app).get(`${BASE}?${query}`).set('Authorization', token);
      expect(res.status).toBe(400);
    }
  });

  it('answers 404 when the user has no student profile', async () => {
    Student.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(404);
  });
});

describe('GET /api/my-extra-hours/:id (REQ-088)', () => {
  it('needs a login', async () => {
    const res = await request(app).get(`${BASE}/${REQUEST_ID}`);
    expect(res.status).toBe(401);
  });

  it('refuses a user who is not an advising student', async () => {
    const res = await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.ADVISOR));
    expect(res.status).toBe(403);
  });

  it('refuses an id that is not a valid id', async () => {
    const res = await request(app)
      .get(`${BASE}/abc`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(400);
    expect(res.body.details[0].message).toBe('Extra-hours request id is not valid');
  });

  it('shows every course with its name, hours, price per hour and subtotal, and the totals', async () => {
    const res = await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      _id: REQUEST_ID.toString(),
      term: { _id: TERM._id.toString(), academicYear: '2026/2027', season: 'Winter' },
      totalHours: 3,
      totalCost: 2800,
      decidedAt: '2026-11-05T10:00:00.000Z',
      settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      responseNote: 'Approved for graduation',
      courses: [
        {
          courseCode: 'CSEN 601',
          courseName: 'Software Engineering',
          hours: 2,
          isRepeat: true,
          rate: 1000,
          subtotal: 2000,
        },
        {
          courseCode: 'DMET 502',
          courseName: 'Computer Graphics',
          hours: 1,
          isRepeat: false,
          rate: 800,
          subtotal: 800,
        },
      ],
    });
  });

  it('looks for the id, the logged-in student and "approved" together', async () => {
    await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(ExtraHoursRequest.findOne).toHaveBeenCalledWith({
      _id: REQUEST_ID.toString(),
      student: STUDENT_ID,
      status: EXTRA_HOURS_DECISION.APPROVED,
    });
  });

  it("answers 404 for another student's request or one that is not approved", async () => {
    ExtraHoursRequest.findOne.mockReturnValue(chain(null));
    const res = await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Extra-hours request not found');
  });

  it('keeps going with an empty name when a course is no longer in the catalogue', async () => {
    Course.find.mockReturnValue(chain([{ code: 'CSEN 601', name: 'Software Engineering' }]));
    const res = await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.courses[1].courseName).toBe('');
  });
});

// REQ-097: three records as the database returns them after the populate (request -> term and course codes).
const RECORD_IDS = { paid: id(0x801), deferred: id(0x802), refunded: id(0x803) };
const populatedRequest = {
  _id: REQUEST_ID,
  courses: [{ courseCode: 'CSEN 601' }, { courseCode: 'DMET 502' }],
  term: { _id: TERM._id, academicYear: '2026/2027', season: 'Winter' },
};
const historyRecords = () => [
  {
    _id: RECORD_IDS.paid,
    student: STUDENT_ID,
    request: populatedRequest,
    option: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.GATEWAY,
    amount: 2800,
    status: FINANCIAL_RECORD_STATUS.PAID,
    transactionRef: 'pi_test_123',
    deferredChargeRef: null,
    installment: { label: null, dueDate: null },
    paidAt: new Date('2026-11-03T10:00:00Z'),
    reversal: null,
    createdAt: new Date('2026-11-03T10:00:00Z'),
  },
  {
    _id: RECORD_IDS.deferred,
    student: STUDENT_ID,
    request: populatedRequest,
    option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
    method: null,
    amount: 1600,
    status: FINANCIAL_RECORD_STATUS.DEFERRED,
    transactionRef: null,
    deferredChargeRef: 'DEF-2026-0001',
    installment: { label: 'Spring 2027 installment', dueDate: new Date('2027-02-01T00:00:00Z') },
    paidAt: null,
    reversal: null,
    createdAt: new Date('2026-11-02T10:00:00Z'),
  },
  {
    _id: RECORD_IDS.refunded,
    student: STUDENT_ID,
    request: null, // the request was deleted: the row must still be shown
    option: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.WALLET,
    amount: 800,
    status: FINANCIAL_RECORD_STATUS.REFUNDED,
    transactionRef: 'WAL-0001',
    deferredChargeRef: null,
    installment: { label: null, dueDate: null },
    paidAt: new Date('2026-10-20T10:00:00Z'),
    reversal: {
      by: id(0x999),
      at: new Date('2026-10-25T10:00:00Z'),
      reason: 'Request cancelled',
      walletTransaction: id(0x998),
    },
    createdAt: new Date('2026-10-20T10:00:00Z'),
  },
];

describe('GET /api/my-extra-hours/history (REQ-097)', () => {
  const HISTORY = `${BASE}/history`;

  beforeEach(() => {
    FinancialRecord.find.mockReturnValue(chain(historyRecords()));
    FinancialRecord.countDocuments.mockResolvedValue(3);
  });

  it('needs a login', async () => {
    const res = await request(app).get(HISTORY);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'refuses a %s',
    async (role) => {
      const res = await request(app).get(HISTORY).set('Authorization', loginAs(role));
      expect(res.status).toBe(403);
      expect(FinancialRecord.find).not.toHaveBeenCalled();
    },
  );

  it("is not read as a request id (the route comes before '/:id')", async () => {
    const res = await request(app)
      .get(HISTORY)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(200);
    expect(ExtraHoursRequest.findOne).not.toHaveBeenCalled();
  });

  it("lists only the student's own records, newest first, with paging meta", async () => {
    const res = await request(app)
      .get(HISTORY)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));

    expect(FinancialRecord.find).toHaveBeenCalledWith({ student: STUDENT_ID });
    const query = FinancialRecord.find.mock.results[0].value;
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 3, pages: 1 });
    expect(res.body.data.items.map((item) => item._id)).toEqual([
      RECORD_IDS.paid.toString(),
      RECORD_IDS.deferred.toString(),
      RECORD_IDS.refunded.toString(),
    ]);
  });

  it('shows each record with its settlement option, status, method, amount, reference, term and courses', async () => {
    const res = await request(app)
      .get(HISTORY)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    const [paid, deferred] = res.body.data.items;

    expect(paid).toEqual({
      _id: RECORD_IDS.paid.toString(),
      createdAt: '2026-11-03T10:00:00.000Z',
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.GATEWAY,
      amount: 2800,
      status: FINANCIAL_RECORD_STATUS.PAID,
      transactionRef: 'pi_test_123',
      deferredChargeRef: null,
      installment: null,
      paidAt: '2026-11-03T10:00:00.000Z',
      reversal: null,
      request: {
        _id: REQUEST_ID.toString(),
        courseCodes: ['CSEN 601', 'DMET 502'],
        term: { academicYear: '2026/2027', season: 'Winter' },
      },
    });
    expect(deferred).toMatchObject({
      option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
      method: null,
      status: FINANCIAL_RECORD_STATUS.DEFERRED,
      deferredChargeRef: 'DEF-2026-0001',
      installment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
    });
  });

  it("loads the request's term and course codes with the records", async () => {
    await request(app).get(HISTORY).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    const query = FinancialRecord.find.mock.results[0].value;
    expect(query.populate).toHaveBeenCalledWith({
      path: 'request',
      select: 'term courses.courseCode',
      populate: { path: 'term', select: 'academicYear season' },
    });
  });

  it('shows when and why a record was reversed, but not who did it or the wallet link', async () => {
    const res = await request(app)
      .get(HISTORY)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    const refunded = res.body.data.items[2];

    expect(refunded.reversal).toEqual({
      at: '2026-10-25T10:00:00.000Z',
      reason: 'Request cancelled',
    });
    expect(refunded.request).toBeNull();
  });

  it('returns an empty page when the student has no records', async () => {
    FinancialRecord.find.mockReturnValue(chain([]));
    FinancialRecord.countDocuments.mockResolvedValue(0);

    const res = await request(app)
      .get(HISTORY)
      .set('Authorization', loginAs(ROLES.ADVISING_STUDENT));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
  });

  it('refuses a page or limit that is not a whole number in range', async () => {
    const token = loginAs(ROLES.ADVISING_STUDENT);
    for (const query of ['page=0', 'limit=101']) {
      const res = await request(app).get(`${HISTORY}?${query}`).set('Authorization', token);
      expect(res.status).toBe(400);
    }
  });
});
