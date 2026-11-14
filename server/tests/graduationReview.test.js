import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GRADUATION_PLAN_STATUS, ROLES } from '../src/config/constants.js';

vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { find: vi.fn(), findById: vi.fn(), countDocuments: vi.fn() },
}));

const { default: GraduationPlan } = await import('../src/models/GraduationPlan.js');
const { listGraduationReviews, getGraduationReview } = await import('../src/services/graduationReview.service.js');

// a fake mongoose query: every chained call returns itself, lean() returns the result
const query = (result) => {
  const q = { sort: () => q, select: () => q, populate: () => q, skip: () => q, limit: () => q, lean: () => Promise.resolve(result) };
  return q;
};

const coordinator = { _id: 'c1', role: ROLES.COORDINATOR };
const advisor = { _id: 'a1', role: ROLES.ADVISOR };

beforeEach(() => {
  vi.clearAllMocks();
  GraduationPlan.find.mockReturnValue(query([{ _id: 'p1', status: GRADUATION_PLAN_STATUS.SUBMITTED }]));
  GraduationPlan.countDocuments.mockResolvedValue(1);
});

describe('listGraduationReviews', () => {
  it('hides drafts from the coordinator', async () => {
    await listGraduationReviews(coordinator, {});
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: { $ne: GRADUATION_PLAN_STATUS.DRAFT } });
  });

  it('shows an advisor only their own non-draft plans', async () => {
    await listGraduationReviews(advisor, {});
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: { $ne: GRADUATION_PLAN_STATUS.DRAFT }, advisor: 'a1' });
  });

  it('returns an empty list for status=draft without querying', async () => {
    const result = await listGraduationReviews(advisor, { status: GRADUATION_PLAN_STATUS.DRAFT });
    expect(result.items).toEqual([]);
    expect(result.meta.total).toBe(0);
    expect(GraduationPlan.find).not.toHaveBeenCalled();
  });

  it('applies a status filter', async () => {
    await listGraduationReviews(coordinator, { status: GRADUATION_PLAN_STATUS.SUBMITTED });
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: GRADUATION_PLAN_STATUS.SUBMITTED });
  });

  it('refuses other roles', async () => {
    await expect(listGraduationReviews({ _id: 's1', role: ROLES.ADVISING_STUDENT }, {})).rejects.toThrow('permission');
  });
});

describe('getGraduationReview', () => {
  const found = (plan) => GraduationPlan.findById.mockReturnValue(query(plan));

  it('returns a submitted plan to the coordinator', async () => {
    found({ _id: 'p1', status: GRADUATION_PLAN_STATUS.SUBMITTED, advisor: { _id: 'a2' } });
    expect((await getGraduationReview(coordinator, 'p1'))._id).toBe('p1');
  });

  it('returns an advisor their own plan', async () => {
    found({ _id: 'p1', status: GRADUATION_PLAN_STATUS.SUBMITTED, advisor: { _id: 'a1' } });
    expect((await getGraduationReview(advisor, 'p1'))._id).toBe('p1');
  });

  it('answers 404 for another advisor’s plan', async () => {
    found({ _id: 'p1', status: GRADUATION_PLAN_STATUS.SUBMITTED, advisor: { _id: 'a2' } });
    await expect(getGraduationReview(advisor, 'p1')).rejects.toThrow('not found');
  });

  it('answers 404 for a draft, even for its own advisor', async () => {
    found({ _id: 'p1', status: GRADUATION_PLAN_STATUS.DRAFT, advisor: { _id: 'a1' } });
    await expect(getGraduationReview(advisor, 'p1')).rejects.toThrow('not found');
  });

  it('answers 404 when the plan does not exist', async () => {
    found(null);
    await expect(getGraduationReview(coordinator, 'p1')).rejects.toThrow('not found');
  });
});