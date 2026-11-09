import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-095: advising students, Advisors and Coordinators view the status and decision history of
// extra-hours requests. Models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { find: vi.fn() } }));

const LIST = '/api/advising-schedules/extra-credit-requests';
const ADVISOR_ONE = '64b000000000000000000011';
const ADVISOR_TWO = '64b000000000000000000012';
const COORDINATOR = '64b000000000000000000013';
const STUDENT_USER_A = '64b0000000000000000000f1';
const STUDENT_A = '64b0000000000000000000b1';
const STUDENT_B = '64b0000000000000000000b2';
const REQ_A = '64b0000000000000000000d1';
const REQ_B = '64b0000000000000000000d2';
const REQ_OLD = '64b0000000000000000000d3';

const tokenFor = (role, _id) => {
  const user = { _id, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const asCoordinator = () => tokenFor('coordinator', COORDINATOR);
const asAdvisorOne = () => tokenFor('advisor', ADVISOR_ONE);
const asStudentA = () => tokenFor('advising_student', STUDENT_USER_A);

const lean = (value) => ({ select: () => ({ lean: vi.fn().mockResolvedValue(value) }) });
const advisorOne = { _id: ADVISOR_ONE, fullName: 'Dr. Advisor One', role: 'advisor' };
const advisorTwo = { _id: ADVISOR_TWO, fullName: 'Dr. Advisor Two', role: 'advisor' };
const coordinator = { _id: COORDINATOR, fullName: 'Coordinator Sara', role: 'coordinator' };

// Student A (advisor one): an approved request with a stored history, then paid.
// Student B (advisor two): a pending request, and an old rejected request saved before history existed.
const scheduleA = {
  _id: '64b0000000000000000000c1',
  student: { _id: STUDENT_A, studentId: '64-10001', user: { fullName: 'Ahmed Hassan' }, advisor: advisorOne },
  term: { _id: 't1', season: 'Winter', academicYear: '2026/2027' },
  extraCreditRequests: [
    {
      _id: REQ_A,
      requestedHours: 2,
      courses: [{ courseId: 'c1', code: 'CSEN 601', hours: 2, isRepeated: false }],
      totalCost: 1600,
      requestedAt: new Date('2026-11-01T10:00:00Z'),
      requestedBy: advisorOne,
      decision: { status: 'approved', decidedBy: coordinator, decidedAt: new Date('2026-11-02T10:00:00Z'), note: 'OK' },
      settlement: { status: 'paid', option: 'pay_now', method: 'wallet' },
      // stored out of order on purpose: the reply sorts oldest first
      history: [
        { status: 'paid', by: { _id: STUDENT_USER_A, fullName: 'Ahmed Hassan', role: 'advising_student' }, at: new Date('2026-11-03T10:00:00Z') },
        { status: 'pending', by: advisorOne, at: new Date('2026-11-01T10:00:00Z') },
        { status: 'approved', by: coordinator, at: new Date('2026-11-02T10:00:00Z'), note: 'OK' },
        { status: 'awaiting_payment_choice', by: coordinator, at: new Date('2026-11-02T10:00:00Z') },
      ],
    },
  ],
};
const scheduleB = {
  _id: '64b0000000000000000000c2',
  student: { _id: STUDENT_B, studentId: '64-10002', user: { fullName: 'Mona Adel' }, advisor: advisorTwo },
  term: { _id: 't1', season: 'Winter', academicYear: '2026/2027' },
  extraCreditRequests: [
    {
      _id: REQ_B,
      requestedHours: 1,
      courses: [{ courseId: 'c2', code: 'MATH 301', hours: 1, isRepeated: true }],
      totalCost: 1000,
      requestedAt: new Date('2026-11-04T10:00:00Z'),
      requestedBy: advisorTwo,
      decision: { status: 'pending' },
      history: [{ status: 'pending', by: advisorTwo, at: new Date('2026-11-04T10:00:00Z') }],
    },
    {
      _id: REQ_OLD,
      requestedHours: 1,
      courses: [],
      totalCost: 800,
      requestedAt: new Date('2026-10-01T10:00:00Z'),
      requestedBy: advisorTwo,
      decision: { status: 'rejected', decidedBy: coordinator, decidedAt: new Date('2026-10-02T10:00:00Z'), note: 'Not now' },
    },
  ],
};

const schedulesAre = (list) => {
  const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(list) };
  AdvisingSchedule.find.mockReturnValue(chain);
};

beforeEach(() => {
  vi.clearAllMocks();
  schedulesAre([scheduleA, scheduleB]);
  Student.find.mockReturnValue(lean([{ _id: STUDENT_A }])); // advisor one's assigned students
  Student.findOne.mockReturnValue(lean({ _id: STUDENT_A })); // the logged-in advising student
});

describe('GET /api/advising-schedules/extra-credit-requests/:requestId (REQ-095)', () => {
  it('returns the status and decision history, oldest first, with who did each step', async () => {
    const res = await request(app).get(`${LIST}/${REQ_A}`).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(REQ_A);
    expect(res.body.data.history.map((h) => h.status)).toEqual([
      'pending',
      'approved',
      'awaiting_payment_choice',
      'paid',
    ]);
    expect(res.body.data.history[1]).toMatchObject({
      status: 'approved',
      note: 'OK',
      by: { fullName: 'Coordinator Sara', role: 'coordinator' },
    });
  });

  it('works out a history for a request saved before history existed', async () => {
    const res = await request(app).get(`${LIST}/${REQ_OLD}`).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data.history).toEqual([
      expect.objectContaining({ status: 'pending', by: { fullName: 'Dr. Advisor Two', role: 'advisor' } }),
      expect.objectContaining({ status: 'rejected', note: 'Not now', by: { fullName: 'Coordinator Sara', role: 'coordinator' } }),
    ]);
  });

  it('lets an advising student open their own request', async () => {
    const res = await request(app).get(`${LIST}/${REQ_A}`).set('Authorization', asStudentA());
    expect(res.status).toBe(200);
    expect(res.body.data.canDecide).toBe(false);
  });

  it("hides another student's request from an advising student", async () => {
    const res = await request(app).get(`${LIST}/${REQ_B}`).set('Authorization', asStudentA());
    expect(res.status).toBe(404);
  });

  it("hides a request of another advisor's student from an Advisor", async () => {
    const res = await request(app).get(`${LIST}/${REQ_B}`).set('Authorization', asAdvisorOne());
    expect(res.status).toBe(404);
  });

  it('opens an old request saved without an id by its list id (<scheduleId>-<position>)', async () => {
    const legacy = {
      ...scheduleB,
      extraCreditRequests: [{ ...scheduleB.extraCreditRequests[1], _id: undefined }],
    };
    schedulesAre([legacy]);
    const res = await request(app)
      .get(`${LIST}/${scheduleB._id}-0`)
      .set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(`${scheduleB._id}-0`);
    expect(res.body.data.legacy).toBe(true);
    expect(res.body.data.canDecide).toBe(false);
    expect(AdvisingSchedule.find.mock.calls[0][0]._id).toBe(scheduleB._id);
  });

  it('returns 400 for an id that is not an id', async () => {
    const res = await request(app).get(`${LIST}/abc`).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });

  it('is refused to normal students', async () => {
    const res = await request(app)
      .get(`${LIST}/${REQ_A}`)
      .set('Authorization', tokenFor('normal_student', STUDENT_USER_A));
    expect(res.status).toBe(403);
  });
});

describe('GET /api/advising-schedules/extra-credit-requests by role (REQ-095)', () => {
  it('shows a Coordinator every request, each with its history, and lets them decide pending ones', async () => {
    const res = await request(app).get(LIST).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => r.id).sort()).toEqual([REQ_A, REQ_B, REQ_OLD].sort());
    expect(res.body.data.every((r) => Array.isArray(r.history) && r.history.length > 0)).toBe(true);
    expect(res.body.data.find((r) => r.id === REQ_B).canDecide).toBe(true);
    expect(res.body.data.find((r) => r.id === REQ_A).canDecide).toBe(false);
  });

  it("shows an Advisor only their students' requests and the ones they made", async () => {
    const res = await request(app).get(LIST).set('Authorization', asAdvisorOne());

    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => r.id)).toEqual([REQ_A]);
    expect(res.body.data[0].canDecide).toBe(false);
    const filter = AdvisingSchedule.find.mock.calls[0][0];
    expect(filter.$or).toEqual([
      { student: { $in: [STUDENT_A] } },
      { 'extraCreditRequests.requestedBy': ADVISOR_ONE },
    ]);
  });

  it('shows an advising student only their own requests', async () => {
    const res = await request(app).get(LIST).set('Authorization', asStudentA());

    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => r.id)).toEqual([REQ_A]);
    expect(Student.findOne).toHaveBeenCalledWith({ user: STUDENT_USER_A });
    expect(AdvisingSchedule.find.mock.calls[0][0].student).toBe(STUDENT_A);
  });

  it("ignores a student ID search from an advising student (they only see their own)", async () => {
    const res = await request(app)
      .get(LIST)
      .query({ studentId: '64-10002' })
      .set('Authorization', asStudentA());

    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => r.id)).toEqual([REQ_A]);
    expect(Student.find).not.toHaveBeenCalled();
  });

  it('returns an empty list for an advising student without a student profile', async () => {
    Student.findOne.mockReturnValue(lean(null));
    const res = await request(app).get(LIST).set('Authorization', asStudentA());

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(AdvisingSchedule.find).not.toHaveBeenCalled();
  });
});
