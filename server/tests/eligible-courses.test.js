import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Term from '../src/models/Term.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { bachelorTermOf } from '../src/services/bachelorTerm.js';
import {
  computeEligibleCourses,
  getEligibleCourses as getEligibleCoursesService,
} from '../src/services/eligibleCourses.service.js';

// The models are mocked so these tests need no database.
// REQ-060: no student here has a bachelor term (bachelorTerm.js reads BachelorProject, which is not mocked)
vi.mock('../src/services/bachelorTerm.js', async (importOriginal) => ({
  ...(await importOriginal()),
  bachelorTermOf: vi.fn(async () => null),
}));
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findById: vi.fn(), findOne: vi.fn() } }));

const id = (n) => n.toString(16).padStart(24, '0');

const student = {
  _id: id(10),
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 5,
  user: { fullName: 'Mariam Khaled', email: 'mariam@student.guc.edu.eg', role: 'advising_student' },
  advisor: { _id: id(2), fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' }, // the advisor user below
};
const term = { _id: id(20), academicYear: '2026/2027', season: 'Winter' };

const rec = (courseCode, academicYear, season, status, sitting = 'regular') => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours: 6,
  academicYear,
  season,
  sitting,
  status,
});

// An offering as returned by Offering.find().populate('course').lean().
const offering = (
  code,
  { published = true, seasons = ['Winter'], prerequisites = [], n = 1 } = {},
) => ({
  _id: id(100 + n),
  isPublished: published,
  instructors: ['Dr. Sami'],
  slots: [
    {
      _id: id(200 + n),
      type: 'lecture',
      groupNumber: 1,
      day: 'Sunday',
      startTime: '08:30',
      endTime: '10:00',
      maxCapacity: 30,
      assignedCount: 12,
    },
  ],
  course: {
    _id: id(300 + n),
    code,
    name: `${code} name`,
    type: 'core',
    creditHours: 6,
    lectureHours: 3,
    tutorialHours: 1,
    labHours: 2,
    majors: ['CSEN', 'DMET'],
    offeringSeasons: seasons,
    prerequisites,
    recommendedSemesters: [
      { major: 'CSEN', semester: 6 },
      { major: 'DMET', semester: 4 },
    ],
  },
});

const codesOf = (list) => list.map((c) => c.code);
const compute = (offerings, records = []) =>
  computeEligibleCourses({ student, term, offerings, records });

describe('computeEligibleCourses (REQ-070)', () => {
  it('lists a published offering of the season with no prerequisites', () => {
    const [item] = compute([offering('CSEN 601')]);
    expect(item).toMatchObject({
      offeringId: id(101),
      code: 'CSEN 601',
      name: 'CSEN 601 name',
      type: 'core',
      creditHours: 6,
      lectureHours: 3,
      tutorialHours: 1,
      labHours: 2,
      majors: ['CSEN', 'DMET'],
      offeringSeasons: ['Winter'],
      recommendedSemester: 6, // CS maps to the CSEN catalogue major
      recommendedSemesters: [
        { major: 'CSEN', semester: 6 },
        { major: 'DMET', semester: 4 },
      ],
      prerequisites: [],
      instructors: ['Dr. Sami'],
    });
    expect(item.slots[0]).toMatchObject({ day: 'Sunday', remainingCapacity: 18 });
  });

  it('excludes completed courses', () => {
    const records = [rec('CSEN 601', '2024/2025', 'Winter', 'passed')];
    expect(compute([offering('CSEN 601'), offering('CSEN 602', { n: 2 })], records)).toHaveLength(
      1,
    );
  });

  it('counts a course failed and then passed in a makeup as completed', () => {
    const records = [
      rec('MATH 103', '2024/2025', 'Winter', 'failed'),
      rec('MATH 103', '2024/2025', 'Winter', 'passed', 'first_makeup'),
    ];
    expect(compute([offering('MATH 103')], records)).toEqual([]);
  });

  it('excludes courses being taken now', () => {
    const records = [rec('CSEN 601', '2026/2027', 'Winter', 'current')];
    expect(compute([offering('CSEN 601')], records)).toEqual([]);
  });

  // PM decision: a course that passes the eligibility rules is listed even if it is a mandatory candidate (a failed or
  // unattended course). The rules themselves (season, prerequisites, completed, being taken now) still apply to it.
  describe('mandatory candidates (failed or unattended courses)', () => {
    it('lists a failed course that is offered in the term season and has its prerequisites passed', () => {
      const records = [
        rec('CSEN 601', '2024/2025', 'Winter', 'passed'),
        rec('CSEN 701', '2025/2026', 'Winter', 'failed'),
      ];
      const offerings = [offering('CSEN 701', { prerequisites: ['CSEN 601'] })];
      expect(codesOf(compute(offerings, records))).toEqual(['CSEN 701']);
    });

    it('lists a failed course with no prerequisites', () => {
      const records = [rec('MATH 203', '2024/2025', 'Spring', 'failed')];
      expect(codesOf(compute([offering('MATH 203')], records))).toEqual(['MATH 203']);
    });

    it('lists an unattended course that passes the rules', () => {
      const records = [rec('PHYSp 301', '2025/2026', 'Winter', 'unattended')];
      expect(codesOf(compute([offering('PHYSp 301')], records))).toEqual(['PHYSp 301']);
    });

    it('lists failed and unattended courses together with the other eligible courses, sorted by code', () => {
      const records = [
        rec('MATH 203', '2024/2025', 'Spring', 'failed'),
        rec('PHYSp 301', '2025/2026', 'Winter', 'unattended'),
      ];
      const offerings = [
        offering('PHYSp 301', { n: 2 }),
        offering('CSEN 601', { n: 3 }),
        offering('MATH 203'),
      ];
      expect(codesOf(compute(offerings, records))).toEqual(['CSEN 601', 'MATH 203', 'PHYSp 301']);
    });

    it.each(['failed', 'unattended'])(
      'does not list a %s course that is not offered in the term season',
      (status) => {
        const records = [rec('CSEN 601', '2025/2026', 'Spring', status)];
        const offerings = [offering('CSEN 601', { seasons: ['Spring', 'Summer'] })];
        expect(compute(offerings, records)).toEqual([]);
      },
    );

    it.each(['failed', 'unattended'])(
      'does not list a %s course with an unmet prerequisite',
      (status) => {
        const records = [rec('CSEN 701', '2025/2026', 'Winter', status)];
        const offerings = [offering('CSEN 701', { prerequisites: ['CSEN 601'] })];
        expect(compute(offerings, records)).toEqual([]);
      },
    );

    it('does not list a failed course that was passed in a makeup: it is completed', () => {
      const records = [
        rec('MATH 103', '2024/2025', 'Winter', 'failed'),
        rec('MATH 103', '2024/2025', 'Winter', 'passed', 'first_makeup'),
      ];
      expect(compute([offering('MATH 103')], records)).toEqual([]);
    });

    it('does not list a failed course that is being retaken now', () => {
      const records = [
        rec('CSEN 601', '2025/2026', 'Winter', 'failed'),
        rec('CSEN 601', '2026/2027', 'Winter', 'current'),
      ];
      expect(compute([offering('CSEN 601')], records)).toEqual([]);
    });

    it('does not list an unpublished offering of a failed course', () => {
      const records = [rec('CSEN 601', '2025/2026', 'Winter', 'failed')];
      expect(compute([offering('CSEN 601', { published: false })], records)).toEqual([]);
    });
  });

  it('excludes a course whose prerequisite is not passed', () => {
    expect(compute([offering('CSEN 701', { prerequisites: ['CSEN 601'] })])).toEqual([]);
  });

  it('excludes a course whose prerequisite is only failed or being taken', () => {
    const offerings = [offering('CSEN 701', { prerequisites: ['CSEN 601'] })];
    expect(compute(offerings, [rec('CSEN 601', '2025/2026', 'Winter', 'failed')])).toEqual([]);
    expect(compute(offerings, [rec('CSEN 601', '2026/2027', 'Winter', 'current')])).toEqual([]);
  });

  it('includes a course once all its prerequisites are passed (codes compared ignoring case)', () => {
    const offerings = [offering('CSEN 701', { prerequisites: ['csen 601', 'MATH 103'] })];
    const records = [
      rec('CSEN 601', '2025/2026', 'Winter', 'passed'),
      rec('MATH 103', '2024/2025', 'Winter', 'failed'),
      rec('MATH 103', '2024/2025', 'Winter', 'passed', 'first_makeup'),
    ];
    expect(codesOf(compute(offerings, records))).toEqual(['CSEN 701']);
    expect(compute(offerings, records.slice(0, 1))).toEqual([]); // MATH 103 missing
  });

  it("excludes a course of another major and keeps one of the student's major or of both", () => {
    const withMajors = (code, majors, n) => {
      const o = offering(code, { n });
      return { ...o, course: { ...o.course, majors } };
    };
    const items = compute([
      withMajors('DMET 501', ['DMET'], 1),
      withMajors('CSEN 501', ['CSEN'], 2),
      withMajors('CSEN 502', ['CSEN', 'DMET'], 3),
    ]);
    expect(codesOf(items)).toEqual(['CSEN 501', 'CSEN 502']); // the student's major is CS (catalogue CSEN)
  });

  it('lists a course of any semester of the major, a later one too', () => {
    const later = offering('CSEN 901', { n: 4 });
    const item = compute([{ ...later, course: { ...later.course, recommendedSemesters: [{ major: 'CSEN', semester: 9 }] } }]);
    expect(codesOf(item)).toEqual(['CSEN 901']);
  });

  it('excludes a course not offered in the term season', () => {
    expect(compute([offering('CSEN 601', { seasons: ['Spring', 'Summer'] })])).toEqual([]);
  });

  it('excludes a PUBLISHED offering whose course lacks the term season, and keeps one that has it', () => {
    // Hand-made data: a published Spring offering of a Winter-only course is contradictory but must still be hidden.
    const springTerm = { ...term, season: 'Spring' };
    const offerings = [
      offering('CSEN 701', { seasons: ['Winter'] }),
      offering('CSEN 702', { seasons: ['Winter', 'Spring'], n: 2 }),
    ];
    expect(offerings.every((o) => o.isPublished)).toBe(true);
    const items = computeEligibleCourses({ student, term: springTerm, offerings, records: [] });
    expect(codesOf(items)).toEqual(['CSEN 702']);
  });

  it('excludes an unpublished offering and one whose course is gone', () => {
    const gone = { ...offering('CSEN 602', { n: 2 }), course: null };
    expect(compute([offering('CSEN 601', { published: false }), gone])).toEqual([]);
  });

  it('sorts by course code and uses null when the major has no recommended semester', () => {
    const noMajor = { ...student, major: null };
    const result = computeEligibleCourses({
      student: noMajor,
      term,
      offerings: [offering('CSEN 602', { n: 2 }), offering('CSEN 601')],
      records: [],
    });
    expect(codesOf(result)).toEqual(['CSEN 601', 'CSEN 602']);
    expect(result[0].recommendedSemester).toBeNull();
  });
});

const chain = (value) => {
  const c = {};
  c.populate = vi.fn(() => c);
  c.sort = vi.fn(() => c);
  c.lean = vi.fn().mockResolvedValue(value);
  return c;
};
const advisingUser = { _id: id(1), role: 'advising_student', isActive: true };
const advisor = { _id: id(2), role: 'advisor', isActive: true };
const otherAdvisor = { _id: id(6), role: 'advisor', isActive: true };
const coordinator = { _id: id(3), role: 'coordinator', isActive: true };
const normalStudent = { _id: id(4), role: 'normal_student', isActive: true };
const administrator = { _id: id(5), role: 'administrator', isActive: true };

const get = (user, url) => {
  User.findById.mockResolvedValue(user);
  return request(app)
    .get(url)
    .set('Authorization', `Bearer ${signToken(user)}`);
};
const URL = '/api/eligible-courses/students/64-10001';

// 25 eligible courses CSEN 601 .. CSEN 625 (zero padded so the sort order is the number order).
const manyOfferings = Array.from({ length: 25 }, (_, i) =>
  offering(`CSEN ${601 + i}`, { n: i + 1 }),
);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain([rec('CSEN 601', '2024/2025', 'Winter', 'passed')]));
  Course.find.mockReturnValue(chain([]));
  Offering.find.mockReturnValue(chain([offering('CSEN 601'), offering('CSEN 602', { n: 2 })]));
  Term.findOne.mockReturnValue(chain(term));
  Term.findById.mockReturnValue(chain(term));
});

describe('GET /api/eligible-courses/students/:studentId (REQ-070)', () => {
  it('401 without a token', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it.each([
    ['an advising student', advisingUser],
    ['a normal student', normalStudent],
    ['the administrator', administrator],
  ])('403 for %s, before anything is read', async (_label, user) => {
    expect((await get(user, URL)).status).toBe(403);
    expect(Student.findOne).not.toHaveBeenCalled();
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it.each([
    ['an advisor', advisor],
    ['a coordinator', coordinator],
  ])('lets %s read the eligible courses of their advising student', async (_label, user) => {
    const res = await get(user, URL);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.student).toEqual({
      studentId: '64-10001',
      fullName: 'Mariam Khaled',
      major: 'CS',
      currentSemester: 5,
    });
    expect(res.body.data.term).toEqual({
      id: term._id,
      academicYear: '2026/2027',
      season: 'Winter',
    });
    // CSEN 601 is passed, so only CSEN 602 is left
    expect(codesOf(res.body.data.items)).toEqual(['CSEN 602']);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(Student.findOne).toHaveBeenCalledWith({ studentId: '64-10001' });
    expect(AcademicRecord.find).toHaveBeenCalledWith({ student: student._id });
    expect(Offering.find).toHaveBeenCalledWith({ term: term._id, isPublished: true });
    expect(JSON.stringify(res.body)).not.toContain('mariam@student.guc.edu.eg');
  });

  it('lets an advisor read a student assigned to another advisor', async () => {
    expect((await get(otherAdvisor, URL)).status).toBe(200);
  });

  it('lets an advisor read a student who has no advisor at all', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, advisor: undefined }));
    expect((await get(advisor, URL)).status).toBe(200);
  });

  it('lets a coordinator read a student assigned to another advisor or to nobody', async () => {
    expect((await get(coordinator, URL)).status).toBe(200);
    Student.findOne.mockReturnValue(chain({ ...student, advisor: null }));
    expect((await get(coordinator, URL)).status).toBe(200);
  });

  it('404 for a missing student and 403 for a student who is not an advising student', async () => {
    Student.findOne.mockReturnValue(chain(null));
    expect((await get(otherAdvisor, URL)).status).toBe(404);
    Student.findOne.mockReturnValue(
      chain({ ...student, user: { ...student.user, role: 'normal_student' } }),
    );
    const res = await get(otherAdvisor, URL);
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/advising students only/);
  });

  it('uses the term open for advising when no termId is given', async () => {
    await get(advisor, URL);
    expect(Term.findOne).toHaveBeenCalled();
    expect(Term.findById).not.toHaveBeenCalled();
  });

  it('uses the termId when given', async () => {
    const res = await get(advisor, `${URL}?termId=${term._id}`);
    expect(res.status).toBe(200);
    expect(Term.findById).toHaveBeenCalledWith(term._id);
    expect(Term.findOne).not.toHaveBeenCalled();
  });

  it('404 when the termId matches no term', async () => {
    Term.findById.mockReturnValue(chain(null));
    expect((await get(advisor, `${URL}?termId=${id(99)}`)).status).toBe(404);
  });

  it('404 when no term is open for advising', async () => {
    Term.findOne.mockReturnValue(chain(null));
    expect((await get(advisor, URL)).status).toBe(404);
  });

  it('404 for an unknown student', async () => {
    Student.findOne.mockReturnValue(chain(null));
    expect((await get(advisor, URL)).status).toBe(404);
  });

  it('403 when the student is not an advising student', async () => {
    Student.findOne.mockReturnValue(
      chain({ ...student, user: { ...student.user, role: 'normal_student' } }),
    );
    expect((await get(advisor, URL)).status).toBe(403);
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it.each([
    ['a malformed student ID', '/api/eligible-courses/students/abc'],
    ['"me"', '/api/eligible-courses/students/me'],
    ['a malformed termId', `${URL}?termId=abc`],
    ['page 0', `${URL}?page=0`],
    ['a non-numeric page', `${URL}?page=x`],
    ['a limit above 100', `${URL}?limit=101`],
  ])('400 for %s', async (_label, url) => {
    expect((await get(advisor, url)).status).toBe(400);
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it('pages the result: page and limit are respected', async () => {
    Offering.find.mockReturnValue(chain(manyOfferings));
    AcademicRecord.find.mockReturnValue(chain([]));

    const first = await get(advisor, URL);
    expect(first.body.data.items).toHaveLength(20);
    expect(first.body.data.meta).toEqual({ page: 1, limit: 20, total: 25, pages: 2 });

    const second = await get(advisor, `${URL}?page=2&limit=10`);
    expect(second.status).toBe(200);
    expect(codesOf(second.body.data.items)).toEqual(
      Array.from({ length: 10 }, (_, i) => `CSEN ${611 + i}`),
    );
    expect(second.body.data.meta).toEqual({ page: 2, limit: 10, total: 25, pages: 3 });

    const last = await get(advisor, `${URL}?page=3&limit=10`);
    expect(last.body.data.items).toHaveLength(5);

    const beyond = await get(advisor, `${URL}?page=4&limit=10`);
    expect(beyond.status).toBe(200);
    expect(beyond.body.data.items).toEqual([]);
    expect(beyond.body.data.meta.total).toBe(25);
  });
});

// ---------- full coverage: the fallbacks for missing data, and the service's own role check ----------

describe('REQ-070 fallbacks for missing course, offering and student data', () => {
  // An offering whose course and offering lack every optional field (old or partial data).
  const sparse = {
    _id: id(150),
    isPublished: true,
    // no instructors, no slots
    course: {
      _id: id(350),
      code: 'CSEN 650',
      name: 'Sparse course',
      type: 'elective',
      creditHours: 4,
      offeringSeasons: ['Winter'],
      // no lectureHours, tutorialHours, labHours, majors, recommendedSemesters or prerequisites
    },
  };

  it('uses empty values when the course and the offering lack optional fields', () => {
    const [item] = compute([sparse]);
    expect(item).toMatchObject({
      offeringId: id(150),
      code: 'CSEN 650',
      lectureHours: 0,
      tutorialHours: 0,
      labHours: 0,
      majors: [],
      offeringSeasons: ['Winter'],
      recommendedSemester: null,
      recommendedSemesters: [],
      prerequisites: [], // a missing prerequisite list also means "no prerequisites" in the filter
      instructors: [],
      slots: [],
    });
  });

  it('treats a slot without assignedCount as empty: the whole capacity remains', () => {
    const withSlot = {
      ...offering('CSEN 651', { n: 51 }),
      slots: [
        {
          _id: id(251),
          type: 'lab',
          groupNumber: 2,
          day: 'Monday',
          startTime: '13:00',
          endTime: '15:00',
          maxCapacity: 20,
        },
      ],
    };
    const [item] = compute([withSlot]);
    expect(item.slots).toEqual([
      {
        id: id(251),
        type: 'lab',
        groupNumber: 2,
        day: 'Monday',
        startTime: '13:00',
        endTime: '15:00',
        remainingCapacity: 20,
      },
    ]);
  });

  it('returns an empty name and a null major when the student has none', async () => {
    Student.findOne.mockReturnValue(
      chain({ ...student, major: undefined, user: { role: 'advising_student' } }),
    );
    const res = await get(advisor, URL);
    expect(res.status).toBe(200);
    expect(res.body.data.student).toEqual({
      studentId: '64-10001',
      fullName: '',
      major: null,
      currentSemester: 5,
    });
    // No major means no catalogue major, so no recommended semester for the student either.
    expect(res.body.data.items.every((item) => item.recommendedSemester === null)).toBe(true);
  });
});

describe('getEligibleCourses service called directly (its own role check, behind the route)', () => {
  it.each([
    ['the administrator', { _id: id(5), role: 'administrator' }],
    ['an advising student', { _id: id(1), role: 'advising_student' }],
    ['a normal student', { _id: id(4), role: 'normal_student' }],
  ])('refuses %s with 403 before reading anything', async (_label, viewer) => {
    await expect(getEligibleCoursesService(viewer, '64-10001')).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(Student.findOne).not.toHaveBeenCalled();
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it('works without the optional query object (defaults to the open term and page 1)', async () => {
    const result = await getEligibleCoursesService({ _id: id(3), role: 'coordinator' }, '64-10001');
    expect(Term.findOne).toHaveBeenCalled();
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
  });
});

// REQ-060: in the student's bachelor term only the bachelor project's approved courses are listed
// (docs/schema.md, "Bachelor term"). CSEN 602 is eligible here (CSEN 601 is passed).
describe('REQ-070 in the bachelor term (REQ-060)', () => {
  const bachelorTerm = (approved) => ({
    projectId: 'p1',
    projectHours: 20,
    courseCodes: ['CSEN 602'],
    requestStatus: approved ? 'approved' : 'pending',
    approved,
    allowedCodes: approved ? ['CSEN 602'] : [],
  });
  beforeEach(() => {
    Offering.find.mockReturnValue(
      chain([offering('CSEN 601'), offering('CSEN 602', { n: 2 }), offering('CSEN 603', { n: 3 })]),
    );
  });
  afterEach(() => bachelorTermOf.mockResolvedValue(null));

  it('lists every eligible course and no bachelor note in a normal term', async () => {
    const res = await get(advisor, URL);
    expect(codesOf(res.body.data.items)).toEqual(['CSEN 602', 'CSEN 603']);
    expect(res.body.data.bachelorTerm).toBeNull();
  });

  it('lists only the approved project courses, with a note saying why', async () => {
    bachelorTermOf.mockResolvedValue(bachelorTerm(true));
    const res = await get(advisor, URL);
    expect(codesOf(res.body.data.items)).toEqual(['CSEN 602']);
    expect(res.body.data.meta.total).toBe(1);
    expect(res.body.data.bachelorTerm.message).toMatch(
      /bachelor term\. Only the bachelor project's courses/,
    );
  });

  it('lists nothing while the project request waits for the Coordinator', async () => {
    bachelorTermOf.mockResolvedValue(bachelorTerm(false));
    const res = await get(advisor, URL);
    expect(res.body.data.items).toEqual([]);
    expect(res.body.data.bachelorTerm.message).toMatch(/once the Coordinator approves/);
  });
});
