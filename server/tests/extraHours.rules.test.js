import { describe, it, expect, vi, beforeEach } from 'vitest';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import approvalRule from '../src/services/workflowRules/approval.rule.js';

// docs/schema.md workflow table: an advising student with a pending extra-hours request is "Pending Approval".
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { exists: vi.fn() } }));

const student = { _id: '64b0000000000000000000b1' };

beforeEach(() => vi.clearAllMocks());

describe('approval.rule.js (REQ-083/087)', () => {
  it('uses priority 50, like every rule for an open request', () => {
    expect(approvalRule.priority).toBe(50);
  });

  it('makes an advising student with a pending request "Pending Approval"', async () => {
    ExtraHoursRequest.exists.mockResolvedValue({ _id: 'r1' });
    expect(await approvalRule.evaluate({ student, role: 'advising_student' })).toEqual({
      workflowStatus: 'Pending Approval',
      blockingStep: 'Approval pending',
    });
    expect(ExtraHoursRequest.exists).toHaveBeenCalledWith({ student: student._id, status: 'pending' });
  });

  it('does not apply once nothing is pending', async () => {
    ExtraHoursRequest.exists.mockResolvedValue(null);
    expect(await approvalRule.evaluate({ student, role: 'advising_student' })).toBeNull();
  });

  it('does not apply to normal students', async () => {
    expect(await approvalRule.evaluate({ student, role: 'normal_student' })).toBeNull();
    expect(ExtraHoursRequest.exists).not.toHaveBeenCalled();
  });
});
