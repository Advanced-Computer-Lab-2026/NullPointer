import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-096: an Advisor withdraws an extra-hours request before the Coordinator decides.
// Models and the workflow state are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findById: vi.fn(), findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), find: vi.fn(), exists: vi.fn() },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const ADVISOR_ONE = '64b000000000000000000011';
const ADVISOR_TWO = '64b000000000000000000012';
const REQUEST_ID = '64b0000000000000000000d1';
const SCHEDULE_ID = '64b0000000000000000000c1';
const STUDENT_ID = '64b0000000000000000000b1';
const URL = `/api/advising-schedules/extra-credit-requests/${REQUEST_ID}/withdraw`;

const tokenFor = (role, _id = ADVISOR_ONE) => {
  const user = { _id, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const lean = (value) => ({ lean: vi.fn().mockResolvedValue(value) });

const pendingRequest = (overrides = {}) => ({
  _id: REQUEST_ID,
  requestedHours: 2,
  courses: [{ courseId: '64b0000000000000000000e1', code: 'CSEN 601', hours: 2, isRepeated: false }],
  totalCost: 1600,
  requestedAt: new Date('2026-11-01T10:00:00Z'),
  requestedBy: ADVISOR_ONE,
  decision: { status: 'pending' },
  history: [{ status: 'pending', by: ADVISOR_ONE, at: new Date('2026-11-01T10:00:00Z') }],
  ...overrides,
});
const scheduleIs = (req) =>
  AdvisingSchedule.findOne.mockReturnValue(
    lean({ _id: SCHEDULE_ID, student: STUDENT_ID, extraCreditRequests: [req] }),
  );
const studentAdvisorIs = (advisor) =>
  Student.findById.mockReturnValue({ select: () => lean({ _id: STUDENT_ID, user: 'u1', advisor }) });

const withdraw = (role = 'advisor', id = ADVISOR_ONE) =>
  request(app).post(URL).set('Authorization', tokenFor(role, id)).send({});

beforeEach(() => {
  vi.clearAllMocks();
  scheduleIs(pendingRequest());
  studentAdvisorIs(ADVISOR_ONE);
  AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean({ _id: SCHEDULE_ID }));
});

describe('POST /api/advising-schedules/extra-credit-requests/:requestId/withdraw (REQ-096)', () => {
  it('withdraws a pending request, releases its hours and cost, and records it in the history', async () => {
    const res = await withdraw();

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.decision.status).toBe('withdrawn');

    const [filter, update] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    // only while it is still pending
    expect(filter.extraCreditRequests.$elemMatch['decision.status']).toBe('pending');
    expect(update.$set['extraCreditRequests.$.decision'].status).toBe('withdrawn');
    expect(update.$inc).toEqual({ extraCreditHoursTotal: -2, totalCreditHours: -2, totalCost: -1600 });
    expect(update.$push['extraCreditRequests.$.history'].$each).toEqual([
      expect.objectContaining({ status: 'withdrawn', by: ADVISOR_ONE }),
    ]);
    expect(update.$set['extraCreditRequests.$.settlement']).toBeUndefined();
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
  });

  it("lets the student's current advisor withdraw a request another advisor made", async () => {
    scheduleIs(pendingRequest({ requestedBy: ADVISOR_TWO }));
    const res = await withdraw();
    expect(res.status).toBe(200);
  });

  it('records the submission first for a request saved before history existed', async () => {
    scheduleIs(pendingRequest({ history: [] }));
    await withdraw();
    const update = AdvisingSchedule.findOneAndUpdate.mock.calls[0][1];
    expect(update.$push['extraCreditRequests.$.history'].$each.map((h) => h.status)).toEqual([
      'pending',
      'withdrawn',
    ]);
  });

  it.each([
    ['approved', /cancellation or refund/],
    ['rejected', /already rejected/],
    ['withdrawn', /already withdrawn/],
  ])('will not withdraw a request that is %s', async (status, message) => {
    scheduleIs(pendingRequest({ decision: { status } }));
    const res = await withdraw();

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(message);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('will not withdraw a paid or deferred request (they are approved)', async () => {
    scheduleIs(
      pendingRequest({
        decision: { status: 'approved' },
        settlement: { status: 'deferred_to_next_installment', option: 'next_installment' },
      }),
    );
    const res = await withdraw();
    expect(res.status).toBe(409);
  });

  it('reports a conflict when the Coordinator decided it meanwhile', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean(null));
    const res = await withdraw();
    expect(res.status).toBe(409);
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
  });

  it("refuses an advisor who neither made the request nor advises the student", async () => {
    studentAdvisorIs(ADVISOR_TWO);
    const res = await withdraw('advisor', '64b000000000000000000099');
    expect(res.status).toBe(403);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown request', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(null));
    const res = await withdraw();
    expect(res.status).toBe(404);
  });

  it('returns 400 for a request id that is not an id', async () => {
    const res = await request(app)
      .post('/api/advising-schedules/extra-credit-requests/abc/withdraw')
      .set('Authorization', tokenFor('advisor'))
      .send({});
    expect(res.status).toBe(400);
  });

  it.each(['coordinator', 'advising_student'])('is for Advisors only (refuses %s)', async (role) => {
    const res = await withdraw(role);
    expect(res.status).toBe(403);
    expect(AdvisingSchedule.findOne).not.toHaveBeenCalled();
  });

  it('needs a signed-in user', async () => {
    const res = await request(app).post(URL).send({});
    expect(res.status).toBe(401);
  });
});

describe('canWithdraw on the list (REQ-096)', () => {
  const schedules = [
    {
      _id: SCHEDULE_ID,
      student: { _id: STUDENT_ID, studentId: '64-10001', user: { fullName: 'Ahmed' }, advisor: { _id: ADVISOR_ONE } },
      term: { _id: 't1', season: 'Winter', academicYear: '2026/2027' },
      extraCreditRequests: [
        pendingRequest({ requestedBy: { _id: ADVISOR_ONE, fullName: 'Dr. One' } }),
        pendingRequest({ _id: '64b0000000000000000000d2', decision: { status: 'approved' } }),
      ],
    },
  ];
  const listAs = (role, id) => {
    const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(schedules) };
    AdvisingSchedule.find.mockReturnValue(chain);
    Student.find.mockReturnValue({ select: () => lean([{ _id: STUDENT_ID }]) });
    return request(app).get('/api/advising-schedules/extra-credit-requests').set('Authorization', tokenFor(role, id));
  };

  it('is true for an Advisor on a pending request only', async () => {
    const res = await listAs('advisor', ADVISOR_ONE);
    const byId = Object.fromEntries(res.body.data.map((r) => [r.id, r.canWithdraw]));
    expect(byId).toEqual({ [REQUEST_ID]: true, '64b0000000000000000000d2': false });
  });

  it('is false for a Coordinator', async () => {
    const res = await listAs('coordinator', '64b000000000000000000013');
    expect(res.body.data.every((r) => r.canWithdraw === false)).toBe(true);
  });
});
