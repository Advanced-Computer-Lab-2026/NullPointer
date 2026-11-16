import { describe, it, expect, vi, beforeEach } from 'vitest';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import slotChange from '../src/services/workflowRules/slotChange.rule.js';
import readyToProcess from '../src/services/workflowRules/readyToProcess.rule.js';
import { BLOCKING_STEPS, WORKFLOW_STATUS_VALUES } from '../src/config/constants.js';

// REQ-006: the "Change Request Pending" and "Ready to Process" workflow rules (docs/schema.md, workflow table).
// No database: the models are mocked.
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/SlotChangeRequest.js', () => ({ default: { exists: vi.fn() } }));

const student = { _id: '64b0000000000000000000b1' };
const SCHEDULE_ID = '64b0000000000000000000c1';
const advising = { student, role: 'advising_student' };
// AdvisingSchedule.findOne(...).sort(...).select(...).lean()
const latest = (value) => {
  const chain = {
    sort: vi.fn(() => chain),
    select: vi.fn(() => chain),
    lean: vi.fn().mockResolvedValue(value),
  };
  return chain;
};
const ready = (extra = {}) => ({ _id: SCHEDULE_ID, status: 'ready_for_review', ...extra });
// SlotChangeRequest.exists({ status }) answers by the status it is asked about.
const requests = ({ pending = false, closed = false } = {}) =>
  SlotChangeRequest.exists.mockImplementation(async (filter) =>
    filter.status === 'pending' ? (pending ? { _id: 'p' } : null) : closed ? { _id: 'c' } : null,
  );

beforeEach(() => vi.clearAllMocks());

describe('REQ-006 slotChange workflow rule', () => {
  it('has priority 50, like every rule for an open request', () => {
    expect(slotChange).toMatchObject({ name: 'slotChange', priority: 50 });
  });

  it("a pending request on a ready schedule is 'Change Request Pending'", async () => {
    AdvisingSchedule.findOne.mockReturnValue(latest(ready()));
    requests({ pending: true });
    const result = await slotChange.evaluate(advising);
    expect(result).toEqual({
      workflowStatus: 'Change Request Pending',
      blockingStep: 'Slot-change request decision',
    });
    expect(WORKFLOW_STATUS_VALUES).toContain(result.workflowStatus);
    expect(BLOCKING_STEPS).toContain(result.blockingStep);
    expect(SlotChangeRequest.exists).toHaveBeenCalledWith({
      advisingSchedule: SCHEDULE_ID,
      status: 'pending',
    });
  });

  it('does not apply when no request is pending', async () => {
    AdvisingSchedule.findOne.mockReturnValue(latest(ready()));
    requests({ closed: true });
    expect(await slotChange.evaluate(advising)).toBeNull();
  });

  it.each([
    ['a draft', { _id: SCHEDULE_ID, status: 'draft' }],
    ['a processed schedule', { _id: SCHEDULE_ID, status: 'processed' }],
    ['no schedule', null],
  ])('does not apply to %s', async (_label, schedule) => {
    AdvisingSchedule.findOne.mockReturnValue(latest(schedule));
    expect(await slotChange.evaluate(advising)).toBeNull();
    expect(SlotChangeRequest.exists).not.toHaveBeenCalled();
  });

  it('does not apply to normal students', async () => {
    expect(await slotChange.evaluate({ student, role: 'normal_student' })).toBeNull();
    expect(AdvisingSchedule.findOne).not.toHaveBeenCalled();
  });
});

describe('REQ-006 readyToProcess workflow rule', () => {
  it('has priority 20: above the base schedule rule (10), below open requests (50)', () => {
    expect(readyToProcess).toMatchObject({ name: 'readyToProcess', priority: 20 });
  });

  it("a ready schedule whose requests are all closed is 'Ready to Process'", async () => {
    AdvisingSchedule.findOne.mockReturnValue(latest(ready()));
    requests({ closed: true });
    const result = await readyToProcess.evaluate(advising);
    expect(result).toEqual({
      workflowStatus: 'Ready to Process',
      blockingStep: 'Advisor to process the schedule',
    });
    expect(WORKFLOW_STATUS_VALUES).toContain(result.workflowStatus);
    expect(BLOCKING_STEPS).toContain(result.blockingStep);
  });

  it('does not apply while a request is still pending', async () => {
    AdvisingSchedule.findOne.mockReturnValue(latest(ready()));
    requests({ pending: true, closed: true });
    expect(await readyToProcess.evaluate(advising)).toBeNull();
  });

  it('does not apply when the student made no request: still Ready for Student Review', async () => {
    AdvisingSchedule.findOne.mockReturnValue(latest(ready()));
    requests();
    expect(await readyToProcess.evaluate(advising)).toBeNull();
  });

  it('only counts the requests made after the last reopening', async () => {
    const reopenedAt = new Date('2026-11-10T10:00:00Z');
    AdvisingSchedule.findOne.mockReturnValue(latest(ready({ reopenedAt })));
    requests();
    expect(await readyToProcess.evaluate(advising)).toBeNull();
    for (const [filter] of SlotChangeRequest.exists.mock.calls) {
      expect(filter).toMatchObject({ advisingSchedule: SCHEDULE_ID, createdAt: { $gt: reopenedAt } });
    }
  });

  it.each([
    ['a draft', { _id: SCHEDULE_ID, status: 'draft' }],
    ['a processed schedule', { _id: SCHEDULE_ID, status: 'processed' }],
    ['no schedule', null],
  ])('does not apply to %s', async (_label, schedule) => {
    AdvisingSchedule.findOne.mockReturnValue(latest(schedule));
    expect(await readyToProcess.evaluate(advising)).toBeNull();
    expect(SlotChangeRequest.exists).not.toHaveBeenCalled();
  });

  it('does not apply to normal students', async () => {
    expect(await readyToProcess.evaluate({ student, role: 'normal_student' })).toBeNull();
    expect(AdvisingSchedule.findOne).not.toHaveBeenCalled();
  });
});
