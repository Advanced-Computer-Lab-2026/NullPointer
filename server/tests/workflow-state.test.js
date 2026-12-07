import { describe, it, expect, vi, beforeEach } from 'vitest';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Schedule from '../src/models/Schedule.js';
import { loadRules, recomputeWorkflowState } from '../src/services/workflowState.service.js';

vi.mock('../src/models/Student.js', () => ({ default: { findById: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));
// approval.rule.js (REQ-083/087) finds no pending extra-hours request
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { exists: vi.fn(async () => null) } }));
// mandatoryRemoval.rule.js finds no pending mandatory-removal request
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({ default: { exists: vi.fn(async () => null) } }));
// slotChange.rule.js and readyToProcess.rule.js (REQ-006) find no slot-change request
vi.mock('../src/models/SlotChangeRequest.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { exists: vi.fn() } }));
// REQ-035: swap.rule.js also runs for normal students; with no swap requests it does not apply.
vi.mock('../src/models/SwapRequest.js', () => ({
  default: { find: () => ({ select: () => ({ sort: () => ({ lean: async () => [] }) }) }) },
}));
// Sprint 3: swapMarket.rule.js also runs for normal students; with no marketplace entries it does not apply.
vi.mock('../src/models/SwapEntry.js', () => ({
  default: { findOne: () => ({ sort: () => ({ select: () => ({ lean: async () => null }) }) }) },
}));

const leanOf = (value) => ({ lean: async () => value });
const studentIs = (doc) => Student.findById.mockReturnValue(leanOf(doc));
const roleIs = (role) => User.findById.mockReturnValue({ select: () => leanOf({ role }) });
const latestAdvisingScheduleIs = (doc) =>
  AdvisingSchedule.findOne.mockReturnValue({ sort: () => ({ select: () => leanOf(doc) }) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('loadRules', () => {
  it('loads the rule files, highest priority first', async () => {
    const rules = await loadRules();
    expect(rules.map((rule) => rule.name)).toEqual(expect.arrayContaining(['advisingSchedule', 'normalSchedule']));
    const priorities = rules.map((rule) => rule.priority);
    expect([...priorities].sort((a, b) => b - a)).toEqual(priorities);
  });
});

describe('recomputeWorkflowState: advising students', () => {
  it('maps the latest schedule status and saves a change', async () => {
    studentIs({ _id: 's1', user: 'u1', workflowStatus: 'Draft', blockingStep: 'Advisor to complete the draft' });
    roleIs('advising_student');
    latestAdvisingScheduleIs({ status: 'ready_for_review' });

    const result = await recomputeWorkflowState('s1');

    expect(result).toMatchObject({
      workflowStatus: 'Ready for Student Review',
      blockingStep: 'Student review or slot-change request',
      changed: true,
      rule: 'advisingSchedule',
    });
    expect(Student.updateOne).toHaveBeenCalledWith(
      { _id: 's1' },
      { $set: { workflowStatus: 'Ready for Student Review', blockingStep: 'Student review or slot-change request' } },
    );
  });

  it('removes the blocking step when nothing is left to wait on', async () => {
    studentIs({ _id: 's1', user: 'u1', workflowStatus: 'Ready for Student Review', blockingStep: 'Student review or slot-change request' });
    roleIs('advising_student');
    latestAdvisingScheduleIs({ status: 'processed' });

    await recomputeWorkflowState('s1');

    expect(Student.updateOne).toHaveBeenCalledWith({ _id: 's1' }, { $set: { workflowStatus: 'Processed' }, $unset: { blockingStep: '' } });
  });

  it('does not write when nothing changed', async () => {
    studentIs({ _id: 's1', user: 'u1', workflowStatus: 'Processed' });
    roleIs('advising_student');
    latestAdvisingScheduleIs({ status: 'processed' });
    const result = await recomputeWorkflowState('s1');
    expect(result.changed).toBe(false);
    expect(Student.updateOne).not.toHaveBeenCalled();
  });

  it('keeps the current status when no rule applies', async () => {
    studentIs({ _id: 's1', user: 'u1', workflowStatus: 'Not Started' });
    roleIs('advising_student');
    latestAdvisingScheduleIs(null);
    const result = await recomputeWorkflowState('s1');
    expect(result).toMatchObject({ workflowStatus: 'Not Started', changed: false, rule: null });
  });
});

describe('recomputeWorkflowState: normal students', () => {
  it('marks a student with an assigned schedule as Schedule Assigned', async () => {
    studentIs({ _id: 's2', user: 'u2' });
    roleIs('normal_student');
    Schedule.exists.mockResolvedValue({ _id: 'x' });
    const result = await recomputeWorkflowState('s2');
    expect(result).toMatchObject({ workflowStatus: 'Schedule Assigned', blockingStep: null, changed: true });
  });
});

describe('recomputeWorkflowState: priorities and checks', () => {
  const base = { name: 'base', priority: 10, evaluate: async () => ({ workflowStatus: 'Draft', blockingStep: 'Advisor to complete the draft' }) };

  it('lets a higher-priority rule win', async () => {
    studentIs({ _id: 's1', user: 'u1' });
    roleIs('advising_student');
    const high = { name: 'pending', priority: 50, evaluate: async () => ({ workflowStatus: 'Pending Approval', blockingStep: 'Approval pending' }) };
    const result = await recomputeWorkflowState('s1', { rules: [high, base] });
    expect(result).toMatchObject({ workflowStatus: 'Pending Approval', rule: 'pending' });
  });

  it('falls through to the next rule when a rule returns null', async () => {
    studentIs({ _id: 's1', user: 'u1' });
    roleIs('advising_student');
    const none = { name: 'none', priority: 50, evaluate: async () => null };
    const result = await recomputeWorkflowState('s1', { rules: [none, base] });
    expect(result.rule).toBe('base');
  });

  it('rejects a rule that returns an unknown status or blocking step', async () => {
    studentIs({ _id: 's1', user: 'u1' });
    roleIs('advising_student');
    const badStatus = { name: 'bad', priority: 1, evaluate: async () => ({ workflowStatus: 'Whatever', blockingStep: null }) };
    await expect(recomputeWorkflowState('s1', { rules: [badStatus] })).rejects.toThrow(/unknown workflowStatus/);
    const badStep = { name: 'bad2', priority: 1, evaluate: async () => ({ workflowStatus: 'Draft', blockingStep: 'Typo step' }) };
    await expect(recomputeWorkflowState('s1', { rules: [badStep] })).rejects.toThrow(/unknown blockingStep/);
  });

  it('answers 404 for an unknown student', async () => {
    studentIs(null);
    await expect(recomputeWorkflowState('nope')).rejects.toMatchObject({ statusCode: 404 });
  });
});
