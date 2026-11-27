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
import Term from '../src/models/Term.js';
import { signToken } from '../src/utils/jwt.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { followingTerm, nextInstallment } from '../src/services/settlement.service.js';
import {
  EXTRA_HOURS_DECISION,
  FINANCIAL_RECORD_STATUS,
  ROLES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../src/config/constants.js';

// REQ-090 (choose pay now or next installment) and REQ-092 (confirm the next installment).
// The models and helpers are mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), find: vi.fn(), countDocuments: vi.fn() },
}));
// REQ-102: the settlement page also reads the newest cancellation request (none unless a test sets one)
vi.mock('../src/models/CancellationRequest.js', () => ({
  default: { findOne: vi.fn(() => ({ sort: () => ({ lean: async () => null }) })) },
}));
vi.mock('../src/models/FinancialRecord.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn(), find: vi.fn(), countDocuments: vi.fn() },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const BASE = '/api/my-extra-hours/requests';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const REQUEST_ID = id(0x701);
const RECORD_ID = id(0x801);
const TERM = { _id: id(0x101), academicYear: '2026/2027', season: 'Winter' };

// A query chain: every builder method returns the chain, and lean() resolves to `value`.
const chain = (value) => {
  const query = {};
  ['select', 'sort', 'populate', 'skip', 'limit'].forEach((method) => {
    query[method] = vi.fn(() => query);
  });
  query.lean = vi.fn(async () => value);
  return query;
};

// Sets the logged-in user's role for the next requests.
const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@student.guc.edu.eg', fullName: 'X', role })}`;
};

// An approved request as the database returns it after the term and course-name populate. DMET 502's course is not
// loaded (an id only, as when the catalogue course is gone), so its name falls back to null.
const approvedRequest = (settlement = { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE }) => ({
  _id: REQUEST_ID,
  student: STUDENT_ID,
  term: TERM,
  courses: [
    {
      course: { _id: id(0x201), name: 'Operating Systems' },
      courseCode: 'CSEN 601',
      hours: 4,
      isRepeat: false,
      rate: 800,
      subtotal: 3200,
    },
    {
      course: id(0x202),
      courseCode: 'DMET 502',
      hours: 2,
      isRepeat: true,
      rate: 1000,
      subtotal: 2000,
    },
  ],
  totalHours: 6,
  totalCost: 5200,
  status: EXTRA_HOURS_DECISION.APPROVED,
  decidedAt: new Date('2026-11-01T10:00:00Z'),
  responseNote: 'Approved',
  settlement,
});

const deferredRecord = () => ({
  _id: RECORD_ID,
  student: STUDENT_ID,
  request: REQUEST_ID,
  option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
  method: null,
  amount: 5200,
  status: FINANCIAL_RECORD_STATUS.DEFERRED,
  deferredChargeRef: 'DEF-ABC123DEF456',
  installment: { label: 'Spring 2027 installment', dueDate: new Date('2027-02-01T00:00:00Z') },
  createdAt: new Date('2026-11-12T10:00:00Z'),
});

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID }));
  Term.findOne.mockReturnValue(chain(null));
  FinancialRecord.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain({ _id: REQUEST_ID }));
});

describe('nextInstallment (REQ-092)', () => {
  it('follows Winter -> Spring -> Summer -> Winter of the next academic year', () => {
    expect(followingTerm({ season: 'Winter', academicYear: '2026/2027' })).toEqual({
      season: 'Spring',
      academicYear: '2026/2027',
    });
    expect(followingTerm({ season: 'Spring', academicYear: '2026/2027' })).toEqual({
      season: 'Summer',
      academicYear: '2026/2027',
    });
    expect(followingTerm({ season: 'Summer', academicYear: '2026/2027' })).toEqual({
      season: 'Winter',
      academicYear: '2027/2028',
    });
  });

  it('uses the fixed due date of each season: Winter 1 Oct, Spring 1 Feb, Summer 1 Jun', () => {
    expect(nextInstallment(TERM)).toEqual({
      label: 'Spring 2027 installment',
      dueDate: new Date('2027-02-01T00:00:00Z'),
    });
    expect(nextInstallment({ season: 'Spring', academicYear: '2026/2027' })).toEqual({
      label: 'Summer 2027 installment',
      dueDate: new Date('2027-06-01T00:00:00Z'),
    });
    expect(nextInstallment({ season: 'Summer', academicYear: '2026/2027' })).toEqual({
      label: 'Winter 2027 installment',
      dueDate: new Date('2027-10-01T00:00:00Z'),
    });
  });

  it('never reads the Term model, so a stored term start does not change the due date', () => {
    Term.findOne.mockReturnValue(chain({ termStart: new Date('2027-02-14T07:00:00Z') }));
    expect(nextInstallment(TERM).dueDate).toEqual(new Date('2027-02-01T00:00:00Z'));
    expect(Term.findOne).not.toHaveBeenCalled();
  });
});

describe('access (REQ-090, 092)', () => {
  it('needs a login', async () => {
    const res = await request(app).get(BASE);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'refuses %s',
    async (role) => {
      const auth = loginAs(role);
      const res = await request(app)
        .put(`${BASE}/${REQUEST_ID}/option`)
        .set('Authorization', auth)
        .send({
          option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
        });
      expect(res.status).toBe(403);
      expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it('rejects a malformed request id', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    const res = await request(app).get(`${BASE}/not-an-id`).set('Authorization', auth);
    expect(res.status).toBe(400);
  });

  it('answers 404 for a request that is not one of my approved requests', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(`${BASE}/${REQUEST_ID}`).set('Authorization', auth);
    expect(res.status).toBe(404);
    expect(ExtraHoursRequest.findOne.mock.calls[0][0]).toMatchObject({
      _id: String(REQUEST_ID),
      student: STUDENT_ID,
      status: EXTRA_HOURS_DECISION.APPROVED,
    });
  });
});

describe('GET /api/my-extra-hours/requests (REQ-090)', () => {
  it('lists only my approved requests with their settlement and what I can do', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.find.mockReturnValue(chain([approvedRequest()]));
    ExtraHoursRequest.countDocuments.mockResolvedValue(1);

    const res = await request(app).get(`${BASE}?page=1&limit=10`).set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(ExtraHoursRequest.find).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: EXTRA_HOURS_DECISION.APPROVED,
    });
    expect(res.body.data.meta).toEqual({ page: 1, limit: 10, total: 1, pages: 1 });
    const [item] = res.body.data.items;
    expect(item).toMatchObject({
      id: String(REQUEST_ID),
      term: { academicYear: '2026/2027', season: 'Winter' },
      totalHours: 6,
      totalCost: 5200,
      settlement: { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, option: null },
      canChooseOption: true,
      canConfirmDeferral: false,
    });
    expect(item.courses[1]).toEqual({
      courseCode: 'DMET 502',
      courseName: null,
      hours: 2,
      isRepeat: true,
      rate: 1000,
      subtotal: 2000,
    });
    expect(item.courses[0].courseName).toBe('Operating Systems');
  });
});

describe('Course names on the settlement pages', () => {
  it('reads each course name from the catalogue for one request, and null when it is missing', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    const query = chain(approvedRequest());
    ExtraHoursRequest.findOne.mockReturnValue(query);

    const res = await request(app).get(`${BASE}/${REQUEST_ID}`).set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(query.populate).toHaveBeenCalledWith(
      expect.arrayContaining([{ path: 'courses.course', select: 'name' }]),
    );
    expect(res.body.data.courses.map((c) => [c.courseCode, c.courseName])).toEqual([
      ['CSEN 601', 'Operating Systems'],
      ['DMET 502', null],
    ]);
  });
});

describe('GET /api/my-extra-hours/requests/:id (REQ-090, 092)', () => {
  it('shows the installment a deferral would go to while the choice is open', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(
        approvedRequest({
          status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
          option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
        }),
      ),
    );

    const res = await request(app).get(`${BASE}/${REQUEST_ID}`).set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      canChooseOption: true,
      canConfirmDeferral: true,
      nextInstallment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
      record: null,
    });
    expect(Term.findOne).not.toHaveBeenCalled();
  });

  it('shows the deferred charge once the request is deferred', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(
        approvedRequest({
          status: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
          option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
          financialRecord: RECORD_ID,
        }),
      ),
    );
    FinancialRecord.findOne.mockReturnValue(chain(deferredRecord()));

    const res = await request(app).get(`${BASE}/${REQUEST_ID}`).set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(FinancialRecord.findOne).toHaveBeenCalledWith({ _id: RECORD_ID, student: STUDENT_ID });
    expect(res.body.data).toMatchObject({
      canChooseOption: false,
      canConfirmDeferral: false,
      nextInstallment: null,
      record: {
        status: FINANCIAL_RECORD_STATUS.DEFERRED,
        amount: 5200,
        deferredChargeRef: 'DEF-ABC123DEF456',
        installment: { label: 'Spring 2027 installment' },
      },
      // REQ-102: a deferred charge can be cancelled while no request waits for a decision
      cancellation: null,
      canRequestCancellation: true,
    });
  });

  // REQ-102: the newest cancellation request, and whether the student may ask (again) now
  const deferredWith = (cancellation) => {
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(
        approvedRequest({
          status: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
          option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
          financialRecord: RECORD_ID,
        }),
      ),
    );
    FinancialRecord.findOne.mockReturnValue(chain(deferredRecord()));
    CancellationRequest.findOne.mockReturnValueOnce({
      sort: () => ({ lean: async () => cancellation }),
    });
  };

  it('shows a cancellation request that waits for a decision, and no new request can be made', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    deferredWith({
      _id: 'c1',
      status: 'pending',
      reason: 'I dropped the course',
      createdAt: new Date('2026-11-20T09:00:00Z'),
    });

    const res = await request(app).get(`${BASE}/${REQUEST_ID}`).set('Authorization', auth);

    expect(CancellationRequest.findOne).toHaveBeenCalledWith({
      request: REQUEST_ID,
      student: STUDENT_ID,
    });
    expect(res.body.data).toMatchObject({
      cancellation: { id: 'c1', status: 'pending', reason: 'I dropped the course' },
      canRequestCancellation: false,
    });
  });

  it('shows a rejected request with the staff note, and the student may ask again', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    deferredWith({
      _id: 'c1',
      status: 'rejected',
      reason: 'I dropped the course',
      decisionNote: 'The term already started',
    });

    const res = await request(app).get(`${BASE}/${REQUEST_ID}`).set('Authorization', auth);
    expect(res.body.data).toMatchObject({
      cancellation: { status: 'rejected', decisionNote: 'The term already started' },
      canRequestCancellation: true,
    });
  });

  it('offers no cancellation before the request is paid or deferred', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(chain(approvedRequest()));
    const res = await request(app).get(`${BASE}/${REQUEST_ID}`).set('Authorization', auth);
    expect(res.body.data.canRequestCancellation).toBe(false);
  });
});

describe('PUT /api/my-extra-hours/requests/:id/option (REQ-090)', () => {
  it('saves the choice and keeps the request awaiting payment choice', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(chain(approvedRequest()));

    const res = await request(app)
      .put(`${BASE}/${REQUEST_ID}/option`)
      .set('Authorization', auth)
      .send({ option: SETTLEMENT_OPTIONS.PAY_NOW });

    expect(res.status).toBe(200);
    const [filter, update] = ExtraHoursRequest.findOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({
      student: STUDENT_ID,
      status: EXTRA_HOURS_DECISION.APPROVED,
      'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    });
    expect(update).toEqual({ $set: { 'settlement.option': SETTLEMENT_OPTIONS.PAY_NOW } });
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it.each([{}, { option: 'cash' }])('rejects an invalid option %o', async (body) => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    const res = await request(app)
      .put(`${BASE}/${REQUEST_ID}/option`)
      .set('Authorization', auth)
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('option');
  });

  it('refuses a request that is already settled', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(approvedRequest({ status: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT })),
    );
    const res = await request(app)
      .put(`${BASE}/${REQUEST_ID}/option`)
      .set('Authorization', auth)
      .send({ option: SETTLEMENT_OPTIONS.PAY_NOW });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already added to your next installment/);
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('answers 409 when the request changed meanwhile', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(chain(approvedRequest()));
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await request(app)
      .put(`${BASE}/${REQUEST_ID}/option`)
      .set('Authorization', auth)
      .send({ option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT });
    expect(res.status).toBe(409);
  });
});

describe('POST /api/my-extra-hours/requests/:id/defer (REQ-092)', () => {
  const chosen = () =>
    approvedRequest({
      status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
    });

  it('creates the deferred charge, defers the request, then updates the workflow and notifies me', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(chain(chosen()));
    FinancialRecord.create.mockResolvedValue([deferredRecord()]);

    const res = await request(app)
      .post(`${BASE}/${REQUEST_ID}/defer`)
      .set('Authorization', auth)
      .send({});

    expect(res.status).toBe(200);
    const [[docs, options]] = FinancialRecord.create.mock.calls;
    expect(options).toEqual({ session: null });
    expect(docs[0]).toMatchObject({
      student: STUDENT_ID,
      request: REQUEST_ID,
      option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
      method: null,
      amount: 5200,
      status: FINANCIAL_RECORD_STATUS.DEFERRED,
      installment: { label: 'Spring 2027 installment', dueDate: new Date('2027-02-01T00:00:00Z') },
    });
    expect(docs[0].deferredChargeRef).toMatch(/^DEF-[0-9A-F]{12}$/);
    expect(docs[0]).not.toHaveProperty('transactionRef');

    const [filter, update] = ExtraHoursRequest.findOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({
      'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      'settlement.option': SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
    });
    expect(update.$set).toEqual({
      'settlement.status': SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
      'settlement.financialRecord': RECORD_ID,
    });
    expect(update.$push.history).toMatchObject({
      status: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
      by: USER_ID,
    });

    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith('payment.deferred', {
      users: [USER_ID],
      requestId: RECORD_ID,
      amount: 5200,
    });
  });

  it('defers to the fixed date even when the next term is not set up yet', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    Term.findOne.mockReturnValue(chain(null));
    ExtraHoursRequest.findOne.mockReturnValue(chain(chosen()));
    FinancialRecord.create.mockResolvedValue([deferredRecord()]);

    const res = await request(app)
      .post(`${BASE}/${REQUEST_ID}/defer`)
      .set('Authorization', auth)
      .send({});

    expect(res.status).toBe(200);
    expect(FinancialRecord.create.mock.calls[0][0][0].installment).toEqual({
      label: 'Spring 2027 installment',
      dueDate: new Date('2027-02-01T00:00:00Z'),
    });
    expect(Term.findOne).not.toHaveBeenCalled();
  });

  it('refuses to defer before "next installment" is chosen', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(
        approvedRequest({
          status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
          option: SETTLEMENT_OPTIONS.PAY_NOW,
        }),
      ),
    );
    const res = await request(app)
      .post(`${BASE}/${REQUEST_ID}/defer`)
      .set('Authorization', auth)
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Next installment/);
    expect(FinancialRecord.create).not.toHaveBeenCalled();
  });

  it('cannot defer twice', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(
        approvedRequest({
          status: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
          option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
        }),
      ),
    );
    const res = await request(app)
      .post(`${BASE}/${REQUEST_ID}/defer`)
      .set('Authorization', auth)
      .send({});
    expect(res.status).toBe(409);
    expect(FinancialRecord.create).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('rolls back and does not notify when the request changed meanwhile', async () => {
    const auth = loginAs(ROLES.ADVISING_STUDENT);
    ExtraHoursRequest.findOne.mockReturnValue(chain(chosen()));
    FinancialRecord.create.mockResolvedValue([deferredRecord()]);
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await request(app)
      .post(`${BASE}/${REQUEST_ID}/defer`)
      .set('Authorization', auth)
      .send({});
    expect(res.status).toBe(409);
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });
});
