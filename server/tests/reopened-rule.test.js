import { describe, it, expect, vi, beforeEach } from 'vitest';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import rule from '../src/services/workflowRules/reopened.rule.js';
import { BLOCKING_STEPS, WORKFLOW_STATUS_VALUES } from '../src/config/constants.js';

// REQ-082: the "Reopened" workflow rule (docs/schema.md, workflow table). No database: the model is mocked.
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));

const student = { _id: '64b0000000000000000000b1' };
// AdvisingSchedule.findOne(...).sort(...).select(...).lean()
const latest = (value) => {
  const chain = {
    sort: vi.fn(() => chain),
    select: vi.fn(() => chain),
    lean: vi.fn().mockResolvedValue(value),
  };
  return chain;
};

beforeEach(() => vi.clearAllMocks());

describe('REQ-082 reopened workflow rule', () => {
  it('has priority 60, above the base schedule rules (10) and open requests (50)', () => {
    expect(rule).toMatchObject({ name: 'reopened', priority: 60 });
  });

  it("a reopened draft is 'Reopened', waiting on the advisor", async () => {
    const chain = latest({ status: 'draft', reopenedAt: new Date() });
    AdvisingSchedule.findOne.mockReturnValue(chain);
    const result = await rule.evaluate({ student, role: 'advising_student' });
    expect(result).toEqual({
      workflowStatus: 'Reopened',
      blockingStep: 'Advisor to update the reopened schedule',
    });
    expect(WORKFLOW_STATUS_VALUES).toContain(result.workflowStatus);
    expect(BLOCKING_STEPS).toContain(result.blockingStep);
    expect(AdvisingSchedule.findOne).toHaveBeenCalledWith({ student: student._id });
    expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it.each([
    ['a draft that was never reopened', { status: 'draft' }],
    [
      'a reopened schedule marked ready again',
      { status: 'ready_for_review', reopenedAt: new Date() },
    ],
    ['a processed schedule', { status: 'processed', reopenedAt: new Date() }],
    ['no schedule', null],
  ])('does not apply to %s', async (_label, schedule) => {
    AdvisingSchedule.findOne.mockReturnValue(latest(schedule));
    expect(await rule.evaluate({ student, role: 'advising_student' })).toBeNull();
  });

  it('does not apply to normal students', async () => {
    expect(await rule.evaluate({ student, role: 'normal_student' })).toBeNull();
    expect(AdvisingSchedule.findOne).not.toHaveBeenCalled();
  });
});
