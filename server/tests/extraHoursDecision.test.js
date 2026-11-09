import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import approvalRule from '../src/services/workflowRules/approval.rule.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-087: the Coordinator approves or rejects an extra-hours request with a response note.
// Models, notifications and the workflow state are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findById: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), exists: vi.fn() },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const COORDINATOR_ID = '64b000000000000000000013';
const REQUEST_ID = '64b0000000000000000000d1';
const SCHEDULE_ID = '64b0000000000000000000c1';
const STUDENT_ID = '64b0000000000000000000b1';
const STUDENT_USER_ID = '64b0000000000000000000f1';
const URL = `/api/advising-schedules/extra-credit-requests/${REQUEST_ID}/decision`;

const tokenFor = (role) => {
  const user = { _id: COORDINATOR_ID, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const lean = (value) => ({ lean: vi.fn().mockResolvedValue(value) });

// one pending request: 2 new-course hours (2 x 800) + 1 repeated hour (1 x 1000) = 2600 EGP
const pendingRequest = (overrides = {}) => ({
  _id: REQUEST_ID,
  requestedHours: 3,
  courses: [
    { courseId: '64b0000000000000000000e1', code: 'CSEN 601', hours: 2, isRepeated: false },
    { courseId: '64b0000000000000000000e2', code: 'MATH 301', hours: 1, isRepeated: true },
  ],
  totalCost: 2600,
  eligibility: { passed: true, isGraduatingWithinYear: false },
  decision: { status: 'pending' },
  history: [{ status: 'pending', by: '64b000000000000000000011', at: new Date('2026-11-01T10:00:00Z') }],
  ...overrides,
});
const scheduleWith = (req, overrides = {}) => ({
  _id: SCHEDULE_ID,
  student: STUDENT_ID,
  extraCreditHoursTotal: 3,
  totalCreditHours: 30,
  totalCost: 2600,
  extraCreditRequests: [req],
  ...overrides,
});
const studentIs = (overrides = {}) =>
  Student.findById.mockReturnValue({
    select: () =>
      lean({
        _id: STUDENT_ID,
        user: STUDENT_USER_ID,
        studentId: '64-10001',
        academicStanding: 'Good Academic Standing',
        ...overrides,
      }),
  });

const decide = (body, role = 'coordinator') =>
  request(app).post(URL).set('Authorization', tokenFor(role)).send(body);

beforeEach(() => {
  vi.clearAllMocks();
  AdvisingSchedule.findOne.mockReturnValue(lean(scheduleWith(pendingRequest())));
  AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean({ _id: SCHEDULE_ID }));
  studentIs();
});

describe('POST /api/advising-schedules/extra-credit-requests/:requestId/decision (REQ-087)', () => {
  it('approves a pending request and makes it available for the student to settle', async () => {
    const res = await decide({ decision: 'approved', note: 'Approved for graduation plan' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.decision).toMatchObject({ status: 'approved', note: 'Approved for graduation plan' });
    expect(res.body.data.settlement.status).toBe('awaiting_payment_choice');

    const [filter, update] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    // only while it is still pending
    expect(filter.extraCreditRequests.$elemMatch['decision.status']).toBe('pending');
    expect(update.$set['extraCreditRequests.$.decision']).toMatchObject({
      status: 'approved',
      decidedBy: COORDINATOR_ID,
      note: 'Approved for graduation plan',
    });
    expect(update.$set['extraCreditRequests.$.settlement']).toEqual({ status: 'awaiting_payment_choice' });
    // REQ-095: the decision and the start of settlement are appended to the history
    expect(update.$push['extraCreditRequests.$.history'].$each).toEqual([
      expect.objectContaining({ status: 'approved', by: COORDINATOR_ID, note: 'Approved for graduation plan' }),
      { status: 'awaiting_payment_choice', at: expect.any(Date) },
    ]);
    // approval alone does not activate the hours or touch the schedule's courses
    expect(update.$inc).toBeUndefined();
    expect(JSON.stringify(update)).not.toContain('entries');
  });

  it('notifies the student and updates their workflow state after saving', async () => {
    await decide({ decision: 'approved', note: 'Fine' });

    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith(
      'extraHours.decided',
      expect.objectContaining({
        users: [STUDENT_USER_ID],
        actor: COORDINATOR_ID,
        requestId: REQUEST_ID,
        decision: 'approved',
        note: 'Fine',
      }),
    );
  });

  it('rejects a request with a note and releases its hours and cost', async () => {
    // a request saved before history[] existed
    AdvisingSchedule.findOne.mockReturnValue(lean(scheduleWith(pendingRequest({ history: [] }))));
    const res = await decide({ decision: 'rejected', note: 'The student should retake it next term' });

    expect(res.status).toBe(200);
    expect(res.body.data.decision.status).toBe('rejected');
    expect(res.body.data.settlement.status).toBeNull();

    const update = AdvisingSchedule.findOneAndUpdate.mock.calls[0][1];
    expect(update.$set['extraCreditRequests.$.settlement']).toBeUndefined();
    expect(update.$inc).toEqual({ extraCreditHoursTotal: -3, totalCreditHours: -3, totalCost: -2600 });
    // REQ-095: an older request without history gets its submission recorded before the decision
    expect(update.$push['extraCreditRequests.$.history'].$each.map((h) => h.status)).toEqual(['pending', 'rejected']);
    expect(notifyEvent).toHaveBeenCalledWith(
      'extraHours.decided',
      expect.objectContaining({ decision: 'rejected', note: 'The student should retake it next term' }),
    );
  });

  it('can reject a request that no longer passes the eligibility checks', async () => {
    studentIs({ academicStanding: 'Probation' });
    const res = await decide({ decision: 'rejected', note: 'On probation' });
    expect(res.status).toBe(200);
  });

  it('will not approve when the student is now on probation', async () => {
    studentIs({ academicStanding: 'Probation' });
    const res = await decide({ decision: 'approved', note: 'ok' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/probation/i);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('will not approve a request that failed its eligibility checks', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(scheduleWith(pendingRequest({ eligibility: { passed: false } }))),
    );
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
  });

  it('will not approve more than 3 extra hours for a student not graduating within a year', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(scheduleWith(pendingRequest(), { extraCreditHoursTotal: 4 })),
    );
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/3 extra hours/);
  });

  it('will not approve when the itemized cost does not match the total', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(scheduleWith(pendingRequest({ totalCost: 2400 }))));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/itemized cost/i);
  });

  it('will not decide a request that was already decided', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(scheduleWith(pendingRequest({ decision: { status: 'approved' } }))),
    );
    const res = await decide({ decision: 'rejected', note: 'changed my mind' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already approved/);
  });

  it('reports a conflict when someone else decided it meanwhile', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean(null));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown request', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(null));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(404);
  });

  it.each([
    [{ decision: 'approved' }, 'a missing note'],
    [{ decision: 'approved', note: '   ' }, 'an empty note'],
    [{ decision: 'approved', note: 'x'.repeat(501) }, 'a note over 500 characters'],
    [{ decision: 'withdrawn', note: 'ok' }, 'an unknown decision'],
    [{ note: 'ok' }, 'a missing decision'],
  ])('rejects %o (%s)', async (body) => {
    const res = await decide(body);
    expect(res.status).toBe(400);
    expect(AdvisingSchedule.findOne).not.toHaveBeenCalled();
  });

  it('returns 400 for a request id that is not an id', async () => {
    const res = await request(app)
      .post('/api/advising-schedules/extra-credit-requests/abc/decision')
      .set('Authorization', tokenFor('coordinator'))
      .send({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(400);
  });

  it('is for Coordinators only', async () => {
    const res = await decide({ decision: 'approved', note: 'ok' }, 'advisor');
    expect(res.status).toBe(403);
    expect(AdvisingSchedule.findOne).not.toHaveBeenCalled();
  });

  it('needs a signed-in user', async () => {
    const res = await request(app).post(URL).send({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(401);
  });
});

describe('approval.rule.js (REQ-087)', () => {
  const student = { _id: STUDENT_ID };

  it('makes an advising student with a pending request "Pending Approval"', async () => {
    AdvisingSchedule.exists.mockResolvedValue({ _id: SCHEDULE_ID });
    const result = await approvalRule.evaluate({ student, role: 'advising_student' });
    expect(result).toEqual({ workflowStatus: 'Pending Approval', blockingStep: 'Approval pending' });
  });

  it('does not apply once nothing is pending', async () => {
    AdvisingSchedule.exists.mockResolvedValue(null);
    expect(await approvalRule.evaluate({ student, role: 'advising_student' })).toBeNull();
  });

  it('does not apply to normal students', async () => {
    expect(await approvalRule.evaluate({ student, role: 'normal_student' })).toBeNull();
    expect(AdvisingSchedule.exists).not.toHaveBeenCalled();
  });
});
