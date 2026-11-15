import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GRADUATION_PLAN_STATUS, ROLES } from '../src/config/constants.js';

vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { find: vi.fn(), findById: vi.fn(), countDocuments: vi.fn(), distinct: vi.fn() },
}));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { find: vi.fn() } }));

const { default: GraduationPlan } = await import('../src/models/GraduationPlan.js');
const { default: Student } = await import('../src/models/Student.js');
const { default: User } = await import('../src/models/User.js');
const { listGraduationReviews, listReviewAdvisors } = await import('../src/services/graduationReview.service.js');

const query = (result) => {
  const q = { sort: () => q, select: () => q, populate: () => q, skip: () => q, limit: () => q, lean: () => Promise.resolve(result) };
  return q;
};
const coordinator = { _id: 'c1', role: ROLES.COORDINATOR };
const advisor = { _id: 'a1', role: ROLES.ADVISOR };
const NOT_DRAFT = { $ne: GRADUATION_PLAN_STATUS.DRAFT };

beforeEach(() => {
  vi.clearAllMocks();
  GraduationPlan.find.mockReturnValue(query([]));
  GraduationPlan.countDocuments.mockResolvedValue(0);
  Student.find.mockReturnValue(query([]));
  User.find.mockReturnValue(query([]));
});

describe('REQ-111 filters', () => {
  it('filters the coordinator’s list by advisor', async () => {
    await listGraduationReviews(coordinator, { advisor: 'a2' });
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: NOT_DRAFT, advisor: 'a2' });
  });

  it('ignores the advisor filter for an advisor: they only see their own plans', async () => {
    await listGraduationReviews(advisor, { advisor: 'a2' });
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: NOT_DRAFT, advisor: 'a1' });
  });

  it('filters by submission date', async () => {
    await listGraduationReviews(coordinator, { submittedFrom: '2026-10-01T00:00:00.000Z', submittedTo: '2026-10-31T23:59:59.000Z' });
    expect(GraduationPlan.find).toHaveBeenCalledWith({
      status: NOT_DRAFT,
      submittedAt: { $gte: new Date('2026-10-01T00:00:00.000Z'), $lte: new Date('2026-10-31T23:59:59.000Z') },
    });
  });

  it('filters by status, advisor and date together, and never lists a draft', async () => {
    await listGraduationReviews(coordinator, { status: 'accepted', advisor: 'a2', submittedFrom: '2026-10-01T00:00:00.000Z' });
    expect(GraduationPlan.find).toHaveBeenCalledWith({
      status: 'accepted',
      advisor: 'a2',
      submittedAt: { $gte: new Date('2026-10-01T00:00:00.000Z') },
    });
    const draft = await listGraduationReviews(coordinator, { status: GRADUATION_PLAN_STATUS.DRAFT });
    expect(draft.items).toEqual([]);
  });
});

describe('REQ-112 search', () => {
  it('matches plans by student ID or by advisor name or email', async () => {
    Student.find.mockReturnValue(query([{ _id: 's1' }]));
    User.find.mockReturnValue(query([{ _id: 'a9' }]));
    await listGraduationReviews(coordinator, { q: '  67-10001 ' });

    expect(Student.find.mock.calls[0][0].studentId.test('67-10001')).toBe(true);
    expect(User.find.mock.calls[0][0].role).toBe(ROLES.ADVISOR);
    expect(GraduationPlan.find).toHaveBeenCalledWith({
      status: NOT_DRAFT,
      $or: [{ student: { $in: ['s1'] } }, { advisor: { $in: ['a9'] } }],
    });
  });

  it('is case-insensitive and treats special characters as plain text', async () => {
    await listGraduationReviews(coordinator, { q: 'a.b' });
    const pattern = Student.find.mock.calls[0][0].studentId;
    expect(pattern.test('A.B')).toBe(true);
    expect(pattern.test('axb')).toBe(false);
  });

  it('does not search when the text is blank', async () => {
    await listGraduationReviews(coordinator, { q: '   ' });
    expect(Student.find).not.toHaveBeenCalled();
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: NOT_DRAFT });
  });

  it('keeps an advisor limited to their own plans while searching', async () => {
    await listGraduationReviews(advisor, { q: '67' });
    expect(GraduationPlan.find.mock.calls[0][0].advisor).toBe('a1');
  });

  it('finds an advisor by part of their name or of their GUC email', async () => {
    const advisors = [
      { _id: 'a7', fullName: 'Omar Fathy', email: 'omar.fathy@guc.edu.eg', role: ROLES.ADVISOR },
      { _id: 'a8', fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg', role: ROLES.ADVISOR },
    ];
    // The User mock applies the real query: role, then fullName or email against the search pattern.
    const matching = (filter) =>
      advisors.filter(
        (user) => user.role === filter.role && filter.$or.some((clause) => Object.entries(clause).every(([key, re]) => re.test(user[key]))),
      );

    User.find.mockImplementation((filter) => query(matching(filter)));
    await listGraduationReviews(coordinator, { q: 'fathy' });
    expect(GraduationPlan.find.mock.calls[0][0].$or[1]).toEqual({ advisor: { $in: ['a7'] } });

    await listGraduationReviews(coordinator, { q: 'ADVISOR1@guc' });
    expect(GraduationPlan.find.mock.calls[1][0].$or[1]).toEqual({ advisor: { $in: ['a8'] } });

    await listGraduationReviews(coordinator, { q: 'nobody' });
    expect(GraduationPlan.find.mock.calls[2][0].$or).toEqual([{ student: { $in: [] } }, { advisor: { $in: [] } }]);
  });
});

describe('Coordinator-only filters', () => {
  it('ignores the search and the dates for an advisor', async () => {
    await listGraduationReviews(advisor, { q: '67', submittedFrom: '2026-10-01T00:00:00.000Z', status: 'submitted' });
    expect(Student.find).not.toHaveBeenCalled();
    expect(User.find).not.toHaveBeenCalled();
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: 'submitted', advisor: 'a1' });
  });

  it('refuses an end date before the start date', async () => {
    await expect(
      listGraduationReviews(coordinator, { submittedFrom: '2026-10-31T00:00:00.000Z', submittedTo: '2026-10-01T00:00:00.000Z' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(GraduationPlan.find).not.toHaveBeenCalled();
  });

  it('accepts a range of a single day', async () => {
    await listGraduationReviews(coordinator, { submittedFrom: '2026-10-01T00:00:00.000Z', submittedTo: '2026-10-01T23:59:59.999Z' });
    expect(GraduationPlan.find).toHaveBeenCalledTimes(1);
  });
});

describe('listReviewAdvisors', () => {
  it('returns the advisors that have a non-draft plan', async () => {
    GraduationPlan.distinct.mockResolvedValue(['a1', 'a2']);
    User.find.mockReturnValue(query([{ _id: 'a1', fullName: 'Dr Omar' }]));
    const items = await listReviewAdvisors();
    expect(GraduationPlan.distinct).toHaveBeenCalledWith('advisor', { status: NOT_DRAFT });
    expect(User.find).toHaveBeenCalledWith({ _id: { $in: ['a1', 'a2'] } });
    expect(items).toHaveLength(1);
  });
});