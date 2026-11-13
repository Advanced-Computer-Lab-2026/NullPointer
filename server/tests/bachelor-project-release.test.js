import { describe, it, expect, vi, beforeEach } from 'vitest';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { isActiveRequest, isProjectActive } from '../src/services/bachelorProject.service.js';
import { EXTRA_HOURS_DECISION, SETTLEMENT_STATUS } from '../src/config/constants.js';

vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { findById: vi.fn() } }));

const requestIs = (doc) =>
  ExtraHoursRequest.findById.mockReturnValue({ lean: () => Promise.resolve(doc) });

beforeEach(() => vi.clearAllMocks());

describe('isActiveRequest (REQ-060)', () => {
  it('counts pending and approved requests', () => {
    expect(isActiveRequest({ status: EXTRA_HOURS_DECISION.PENDING })).toBe(true);
    expect(isActiveRequest({ status: EXTRA_HOURS_DECISION.APPROVED })).toBe(true);
  });

  it('does not count withdrawn or rejected requests', () => {
    expect(isActiveRequest({ status: EXTRA_HOURS_DECISION.WITHDRAWN })).toBe(false);
    expect(isActiveRequest({ status: EXTRA_HOURS_DECISION.REJECTED })).toBe(false);
  });

  it('does not count an approved request that was cancelled or refunded', () => {
    expect(
      isActiveRequest({ status: EXTRA_HOURS_DECISION.APPROVED, settlement: { status: SETTLEMENT_STATUS.CANCELLED } }),
    ).toBe(false);
    expect(
      isActiveRequest({ status: EXTRA_HOURS_DECISION.APPROVED, settlement: { status: SETTLEMENT_STATUS.REFUNDED } }),
    ).toBe(false);
  });
});

describe('isProjectActive (REQ-060)', () => {
  it('keeps a project that has no extra-hours request', async () => {
    expect(await isProjectActive({})).toBe(true);
    expect(ExtraHoursRequest.findById).not.toHaveBeenCalled();
  });

  it('keeps a project whose request is pending', async () => {
    requestIs({ status: EXTRA_HOURS_DECISION.PENDING });
    expect(await isProjectActive({ extraHoursRequest: 'r1' })).toBe(true);
  });

  it('releases a project whose request was withdrawn', async () => {
    requestIs({ status: EXTRA_HOURS_DECISION.WITHDRAWN });
    expect(await isProjectActive({ extraHoursRequest: 'r1' })).toBe(false);
  });

  it('releases a project whose request no longer exists', async () => {
    requestIs(null);
    expect(await isProjectActive({ extraHoursRequest: 'r1' })).toBe(false);
  });
});