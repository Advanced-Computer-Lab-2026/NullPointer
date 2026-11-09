import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Student from '../src/models/Student.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { IDS, world, chain, storedRequest, asAdvisor, asCoordinator, asStudent, tokenFor } from './helpers/extraHoursWorld.js';

// REQ-087: the Coordinator approves or rejects a pending request with a response note.
// REQ-096: the Advisor withdraws a request before the Coordinator decides.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), countDocuments: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({ findTermById: vi.fn(), findOpenAdvisingTerm: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const DECIDE = `/api/extra-hours/${IDS.request}/decision`;
const WITHDRAW = `/api/extra-hours/${IDS.request}/withdraw`;

// The stored request as the service reads it before deciding (not populated), and after (populated).
const raw = (overrides = {}) => ({
  ...storedRequest(),
  student: IDS.student,
  term: IDS.term,
  requestedBy: IDS.advisor,
  ...overrides,
});
const stored = (overrides = {}) => {
  ExtraHoursRequest.findOne.mockReturnValue(chain(raw(overrides)));
  ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(raw({ ...overrides, status: 'changed' })));
};
const update = () => ExtraHoursRequest.findOneAndUpdate.mock.calls[0];
const decide = (body, token = asCoordinator()) => request(app).post(DECIDE).set('Authorization', token).send(body);

beforeEach(() => {
  vi.clearAllMocks();
  world({ draftHours: 28 }); // allowance 30: this 3-hour request makes 31, 1 above
  stored();
});

describe('POST /api/extra-hours/:id/decision (REQ-087)', () => {
  it('approves a pending request and makes it available for the student to settle', async () => {
    const res = await decide({ decision: 'approved', note: 'Approved for graduation' });

    expect(res.status).toBe(200);
    const [filter, change, options] = update();
    expect(filter).toEqual({ _id: IDS.request, status: 'pending' }); // only while still pending
    expect(change.$set).toMatchObject({
      status: 'approved',
      decidedBy: IDS.coordinator,
      responseNote: 'Approved for graduation',
      settlement: { status: 'awaiting_payment_choice' },
    });
    expect(change.$set.decidedAt).toBeInstanceOf(Date);
    expect(change.$push.history.$each).toEqual([
      expect.objectContaining({ status: 'approved', by: IDS.coordinator, note: 'Approved for graduation' }),
      { status: 'awaiting_payment_choice', at: expect.any(Date) }, // automatic: no `by`
    ]);
    expect(options).toEqual({ session: null, returnDocument: 'after' });
  });

  it('does not activate the hours or touch the advising schedule on approval', async () => {
    await decide({ decision: 'approved', note: 'ok' });
    expect(JSON.stringify(update()[1])).not.toMatch(/entries|activated/);
  });

  it('checks the rules again against the hours as they are now, after locking the student', async () => {
    await decide({ decision: 'approved', note: 'ok' });
    expect(Student.updateOne).toHaveBeenCalledWith(
      { _id: IDS.student },
      { $currentDate: { updatedAt: true } },
      { session: null },
    );
    // the other active requests are counted without this one
    const othersQuery = ExtraHoursRequest.find.mock.calls.find(([f]) => f.student && f.term)[0];
    expect(othersQuery._id).toEqual({ $ne: IDS.request });
  });

  it('will not approve when the hours changed since the request and the limit is now passed', async () => {
    world({ draftHours: 29, others: [{ courseId: 'x1', hours: 2 }] }); // 29 + 2 + 3 = 34: 4 above 30
    stored();
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/4 hours above.*Reject the request instead/);
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('will not approve when the student is on probation now', async () => {
    world({ draftHours: 28, student: { gpa: 3.9 } });
    stored();
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/probation/);
  });

  it('will not approve when the itemized cost no longer matches the total', async () => {
    stored({ totalCost: 2000 });
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/itemized cost/);
  });

  it('rejects with a note without checking the limits, and keeps no settlement', async () => {
    world({ draftHours: 28, student: { gpa: 3.9 } }); // would fail approval
    stored();
    const res = await decide({ decision: 'rejected', note: 'Retake it next term' });
    expect(res.status).toBe(200);
    const change = update()[1];
    expect(change.$set).toMatchObject({ status: 'rejected', responseNote: 'Retake it next term' });
    expect(change.$set.settlement).toBeUndefined();
    expect(change.$push.history.$each.map((h) => h.status)).toEqual(['rejected']);
  });

  it('notifies the student and updates their workflow state after saving', async () => {
    await decide({ decision: 'approved', note: 'Fine' });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(IDS.student);
    expect(notifyEvent).toHaveBeenCalledWith('extraHours.decided', {
      users: [IDS.studentUser],
      actor: IDS.coordinator,
      requestId: IDS.request,
      decision: 'approved',
      note: 'Fine',
    });
  });

  it.each(['approved', 'rejected', 'withdrawn'])('will not decide a request that is already %s (409)', async (status) => {
    stored({ status });
    const res = await decide({ decision: 'rejected', note: 'x' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(new RegExp(`already ${status}`));
  });

  it('reports a conflict when someone decided or withdrew it meanwhile', async () => {
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown request', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(chain(null));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(404);
  });

  it.each([
    [{ decision: 'approved' }, 'a missing note'],
    [{ decision: 'approved', note: '' }, 'an empty note'],
    [{ decision: 'approved', note: '   ' }, 'a note of spaces'],
    [{ decision: 'approved', note: 'x'.repeat(501) }, 'a note over 500 characters'],
    [{ decision: 'withdrawn', note: 'ok' }, 'an unknown decision'],
    [{ note: 'ok' }, 'a missing decision'],
  ])('rejects %o: %s (400)', async (body) => {
    const res = await decide(body);
    expect(res.status).toBe(400);
    expect(ExtraHoursRequest.findOne).not.toHaveBeenCalled();
  });

  it('accepts a note of exactly 500 characters', async () => {
    const res = await decide({ decision: 'rejected', note: 'x'.repeat(500) });
    expect(res.status).toBe(200);
  });

  it.each([
    ['an Advisor', () => asAdvisor()],
    ['an advising student', () => asStudent()],
  ])('is for Coordinators only (refuses %s)', async (_who, token) => {
    const res = await decide({ decision: 'approved', note: 'ok' }, token());
    expect(res.status).toBe(403);
  });
});

describe('POST /api/extra-hours/:id/withdraw (REQ-096)', () => {
  const withdraw = (token = asAdvisor()) => request(app).post(WITHDRAW).set('Authorization', token).send({});

  it('withdraws a pending request and records it in the history', async () => {
    const res = await withdraw();
    expect(res.status).toBe(200);
    const [filter, change] = update();
    expect(filter).toEqual({ _id: IDS.request, status: 'pending' });
    expect(change.$set).toMatchObject({ status: 'withdrawn' });
    expect(change.$push.history).toMatchObject({ status: 'withdrawn', by: IDS.advisor });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(IDS.student);
  });

  it("lets the student's assigned advisor withdraw a request another advisor made", async () => {
    stored({ requestedBy: IDS.otherAdvisor });
    const res = await withdraw();
    expect(res.status).toBe(200);
  });

  it.each([
    ['approved', /cancellation or refund flow/],
    ['rejected', /already rejected/],
    ['withdrawn', /already withdrawn/],
  ])('will not withdraw a request that is %s (409)', async (status, message) => {
    stored({ status, settlement: status === 'approved' ? { status: 'paid' } : undefined });
    const res = await withdraw();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(message);
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('reports a conflict when the Coordinator decided it meanwhile', async () => {
    ExtraHoursRequest.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await withdraw();
    expect(res.status).toBe(409);
  });

  it("refuses an advisor who neither made the request nor advises the student (403)", async () => {
    const res = await withdraw(tokenFor('advisor', '64b000000000000000000099'));
    expect(res.status).toBe(403);
  });

  it.each([
    ['a Coordinator', () => asCoordinator()],
    ['an advising student', () => asStudent()],
  ])('is for Advisors only (refuses %s)', async (_who, token) => {
    const res = await withdraw(token());
    expect(res.status).toBe(403);
  });
});
