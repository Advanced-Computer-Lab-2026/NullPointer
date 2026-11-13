import { describe, it, expect, vi, beforeEach } from 'vitest';
import BachelorProject from '../src/models/BachelorProject.js';
import Course from '../src/models/Course.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import {
  BACHELOR_PROJECT_SEASONS,
  bachelorAddProblem,
  bachelorTermIssues,
  bachelorTermOf,
  bachelorTermView,
  isOutsideProject,
} from '../src/services/bachelorTerm.js';

// REQ-060: the bachelor term rule shared by the draft, hours, eligible-courses and extra-hours services
// (docs/schema.md, "Bachelor term").
vi.mock('../src/models/BachelorProject.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { findById: vi.fn() } }));

const query = (data) => {
  const q = { select: () => q, collation: () => q, lean: () => Promise.resolve(data) };
  return q;
};

const WINTER = { _id: 't1', season: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-10-01') };
const SPRING = { _id: 't2', season: 'Spring', academicYear: '2026/2027', termStart: new Date('2027-02-01') };
const PROJECT = {
  _id: 'p1',
  term: 't1',
  season: 'Winter',
  courses: [{ courseCode: 'CSEN 701' }, { courseCode: 'HUMA 1001' }],
  extraHoursRequest: 'r1',
  createdAt: new Date('2026-09-15'),
};

beforeEach(() => {
  vi.clearAllMocks();
  BachelorProject.findOne.mockReturnValue(query(PROJECT));
  ExtraHoursRequest.findById.mockReturnValue(query({ status: 'approved', settlement: { status: 'paid' } }));
  Course.findOne.mockReturnValue(query({ creditHours: 20 }));
});

describe('bachelorTermOf (REQ-060)', () => {
  it('is the project term once its request is approved: the project courses may then be in the draft', async () => {
    expect(await bachelorTermOf('s1', WINTER)).toEqual({
      projectId: 'p1',
      projectHours: 20,
      courseCodes: ['CSEN 701', 'HUMA 1001'],
      requestStatus: 'approved',
      approved: true,
      allowedCodes: ['CSEN 701', 'HUMA 1001'],
    });
  });

  it('allows no course while the request is pending', async () => {
    ExtraHoursRequest.findById.mockReturnValue(query({ status: 'pending' }));
    const bachelor = await bachelorTermOf('s1', WINTER);
    expect(bachelor.approved).toBe(false);
    expect(bachelor.allowedCodes).toEqual([]);
  });

  it('is a normal term for another term, for a student with no project, and for a released project', async () => {
    expect(await bachelorTermOf('s1', SPRING)).toBeNull();
    ExtraHoursRequest.findById.mockReturnValue(query({ status: 'withdrawn' }));
    expect(await bachelorTermOf('s1', WINTER)).toBeNull();
    ExtraHoursRequest.findById.mockReturnValue(query({ status: 'approved', settlement: { status: 'refunded' } }));
    expect(await bachelorTermOf('s1', WINTER)).toBeNull();
    BachelorProject.findOne.mockReturnValue(query(null));
    expect(await bachelorTermOf('s1', WINTER)).toBeNull();
  });

  it('keeps a project without courses: the term holds only the project', async () => {
    BachelorProject.findOne.mockReturnValue(query({ ...PROJECT, courses: [], extraHoursRequest: undefined }));
    const bachelor = await bachelorTermOf('s1', WINTER);
    expect(bachelor).toMatchObject({ courseCodes: [], allowedCodes: [], requestStatus: null });
    expect(ExtraHoursRequest.findById).not.toHaveBeenCalled();
  });

  it('matches a project saved before its season had a term by season, for a term starting after it', async () => {
    BachelorProject.findOne.mockReturnValue(
      query({ ...PROJECT, term: undefined, season: 'Spring', courses: [], extraHoursRequest: undefined }),
    );
    expect(await bachelorTermOf('s1', SPRING)).not.toBeNull();
    expect(await bachelorTermOf('s1', { ...SPRING, termStart: new Date('2025-02-01') })).toBeNull();
    expect(await bachelorTermOf('s1', WINTER)).toBeNull();
  });

  it('needs a student and a term', async () => {
    expect(await bachelorTermOf(null, WINTER)).toBeNull();
    expect(await bachelorTermOf('s1', null)).toBeNull();
    expect(BachelorProject.findOne).not.toHaveBeenCalled();
  });

  it('takes the project in Winter or Spring only', () => {
    expect(BACHELOR_PROJECT_SEASONS).toEqual(['Winter', 'Spring']);
  });
});

describe('the draft checks in the bachelor term (REQ-060)', () => {
  const approved = { courseCodes: ['CSEN 701', 'HUMA 1001'], allowedCodes: ['CSEN 701', 'HUMA 1001'], approved: true };
  const pending = { ...approved, allowedCodes: [], approved: false };
  const entry = (courseCode) => ({ courseCode });

  it('lets a normal term through', () => {
    expect(bachelorAddProblem(null, [], [entry('CSEN 801')])).toBeNull();
    expect(bachelorTermIssues(null, [entry('CSEN 801')])).toEqual([]);
    expect(isOutsideProject(null, 'CSEN 801')).toBe(false);
  });

  it('adds only the approved project courses, ignoring case and spaces', () => {
    expect(bachelorAddProblem(approved, [], [entry('csen 701'), entry('HUMA 1001')])).toBeNull();
    expect(bachelorAddProblem(approved, [], [entry('CSEN 801')])).toMatch(
      /CSEN 801 cannot be added: this is the student's bachelor term.*\(CSEN 701, HUMA 1001\)/,
    );
  });

  it('says the project courses wait for approval while the request is pending', () => {
    expect(bachelorAddProblem(pending, [], [entry('CSEN 701')])).toMatch(/once the Coordinator approves/);
  });

  it('never blocks keeping or removing a course that was already in the draft', () => {
    expect(bachelorAddProblem(approved, [entry('CSEN 801')], [entry('CSEN 801')])).toBeNull();
    expect(bachelorAddProblem(approved, [entry('CSEN 801')], [])).toBeNull();
  });

  it('flags every course outside the project once, for the validation list', () => {
    const issues = bachelorTermIssues(approved, [entry('CSEN 701'), entry('CSEN 801'), entry('CSEN 801')]);
    expect(issues).toEqual([
      { code: 'BACHELOR_TERM', message: expect.stringMatching(/^CSEN 801 is not one of the bachelor project's courses/) },
    ]);
    expect(bachelorTermIssues(pending, [entry('CSEN 701')])[0].message).toMatch(/waits for the Coordinator/);
  });

  it('knows which mandatory courses are outside the project', () => {
    expect(isOutsideProject(approved, 'CSEN 701')).toBe(false);
    expect(isOutsideProject(approved, 'MATH 201')).toBe(true);
  });

  it('describes the term for the panels', () => {
    expect(bachelorTermView(null)).toBeNull();
    expect(bachelorTermView({ ...approved, projectHours: 20, requestStatus: 'approved' })).toMatchObject({
      courseCode: 'CSEN 6801',
      projectHours: 20,
      approved: true,
      message: expect.stringMatching(/Only the bachelor project's courses can be taken: CSEN 701, HUMA 1001/),
    });
    expect(bachelorTermView({ ...pending, projectHours: 20 }).message).toMatch(/once the Coordinator approves/);
    expect(bachelorTermView({ courseCodes: [], allowedCodes: [], projectHours: 20 }).message).toMatch(
      /added without other courses/,
    );
  });
});
