import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { ROLES, TERM_SEASONS } from '../src/config/constants.js';
import {
  buildAcademicHistory,
  findViewableStudent,
  getAcademicHistory,
} from '../src/services/academicHistory.service.js';
import { createGraduationPlan, PLAN_SEMESTER } from '../src/services/graduationPlan.service.js';
import { allowedCreditHours } from '../src/services/graduationPlan.creditLimit.js';
import { validateSeedCourses, courses as seed03Courses } from '../seeds/03-courses.seed.js';
import { evalCourses } from '../seeds/eval/curriculum.js';
import {
  GRADUATION_PLAN_STUDENTS,
  SCENARIO_COURSES,
  recordRows,
  studentFacts,
} from '../seeds/14-graduation-plan-demo.seed.js';

// REQ-103 demo seed: runs the REAL service (createGraduationPlan and the plan rules) on the seeded students, with the
// terms an advisor would choose by hand. Only the database calls are mocked; the remaining courses come from the real
// pure history builder. The seed builds the history from whatever catalogue is in the database, so every check runs on
// both catalogues: the evaluation curriculum (npm run seed:eval) and the small catalogue of seed 03.

vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn() },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/services/academicHistory.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  findViewableStudent: vi.fn(),
  getAcademicHistory: vi.fn(),
}));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const ADVISOR_ID = id(0x901);
const EXIT_EXAM_ID = id(0x801);
const advisor = { _id: ADVISOR_ID, role: ROLES.ADVISOR };

const [LAILA, REEM, HOSSAM] = GRADUATION_PLAN_STUDENTS;

const CATALOGUES = [
  ['evaluation curriculum', [...evalCourses, ...SCENARIO_COURSES]],
  ['seed 03 catalogue', [...seed03Courses, ...SCENARIO_COURSES]],
];

// The courses a CS student's remaining list is made from: the same filter as getAcademicHistory.
const inCatalogue = (c) => c.majors.includes('CSEN') && ['core', 'huma'].includes(c.type);
const semesterOf = (c) =>
  (c.recommendedSemesters.find((s) => s.major === 'CSEN') ?? c.recommendedSemesters[0]).semester;

const chain = (value) => {
  const query = { sort: () => query, lean: async () => value };
  return query;
};

const winter = (...courseCodes) => ({ season: 'Winter', courseCodes });
const spring = (...courseCodes) => ({ season: 'Spring', courseCodes });
const summer = (...courseCodes) => ({ season: 'Summer', courseCodes });
// The terms the advisor sends; a season with no course is left out.
const terms = (...list) => list.filter((term) => term.courseCodes.length > 0);

// The student document and academic history the real services would build from this seeded student.
function load(spec, courses) {
  const { gpa } = studentFacts(spec, courses);
  const student = {
    _id: id(0x500 + Number(spec.studentId.slice(-1))),
    studentId: spec.studentId,
    major: 'CS',
    currentSemester: spec.currentSemester,
    advisor: ADVISOR_ID,
    gpa,
  };
  findViewableStudent.mockResolvedValue(student);
  getAcademicHistory.mockResolvedValue(
    buildAcademicHistory(student, recordRows(spec, courses), courses.filter(inCatalogue)),
  );
}

const remainingOf = (spec, courses) =>
  buildAcademicHistory({ major: 'CS' }, recordRows(spec, courses), courses.filter(inCatalogue))
    .remainingCourses;

const create = (spec, courses, chosen) => {
  load(spec, courses);
  return createGraduationPlan(advisor, spec.studentId, { terms: chosen });
};

beforeEach(() => {
  vi.clearAllMocks();
  GraduationPlan.findOne.mockReturnValue(chain(null));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  GraduationPlan.create.mockImplementation(async (doc) => ({ _id: id(0x701), ...doc }));
});

describe.each(CATALOGUES)('on the %s', (_name, courses) => {
  // The courses of semester 10 are not taken yet, so they are left to plan for everybody.
  const later = courses
    .filter((c) => inCatalogue(c) && semesterOf(c) > PLAN_SEMESTER)
    .map((c) => c.code);
  const winterOnly = ['CSEN 6711', 'CSEN 6712', 'CSEN 6713', 'CSEN 6714'];

  describe('67-10001 Laila Mansour: good, with an exit exam', () => {
    it('has the four Winter-only courses left (28 hours, Winter holds 24), one of them failed', () => {
      const remaining = remainingOf(LAILA, courses);
      expect(remaining.map((c) => c.code).sort()).toEqual([...winterOnly, ...later].sort());
      expect(remaining.filter((c) => c.status === 'failed').map((c) => c.code)).toEqual([
        'CSEN 6714',
      ]);
      const winterHours = remaining
        .filter((c) => winterOnly.includes(c.code))
        .reduce((sum, c) => sum + c.creditHours, 0);
      expect(winterHours).toBe(28);
    });

    it('saves the plan with three courses in Winter and the rest later, and links the exit exam', async () => {
      ExitExamRequest.findOne.mockReturnValue(
        chain({ _id: EXIT_EXAM_ID, courseCode: 'CSEN 6714' }),
      );

      const plan = await create(
        LAILA,
        courses,
        terms(winter('CSEN 6711', 'CSEN 6712', 'CSEN 6713'), spring(...later)),
      );

      expect(plan.status).toBe('draft');
      expect(plan.terms[0]).toEqual({
        order: 1,
        season: 'Winter',
        courseCodes: ['CSEN 6711', 'CSEN 6712', 'CSEN 6713'],
        creditHours: 21,
      });
      expect(plan.terms.flatMap((t) => t.courseCodes).sort()).toEqual(
        [...later, 'CSEN 6711', 'CSEN 6712', 'CSEN 6713'].sort(),
      );
      expect(plan.exitExamRequest).toBe(EXIT_EXAM_ID);
    });

    it('is refused without the exit exam: CSEN 6714 stays unassigned', async () => {
      await expect(
        create(
          LAILA,
          courses,
          terms(winter('CSEN 6711', 'CSEN 6712', 'CSEN 6713'), spring(...later)),
        ),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining(
          'these remaining courses are not assigned to a term: CSEN 6714',
        ),
      });
    });

    it('is refused when all four are put in Winter: 28 hours, and no other season offers CSEN 6714', async () => {
      ExitExamRequest.findOne.mockReturnValue(
        chain({ _id: EXIT_EXAM_ID, courseCode: 'CSEN 6714' }),
      );
      await expect(
        create(LAILA, courses, terms(winter(...winterOnly), spring(...later))),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('Winter has 28 credit hours, above the limit of 24'),
      });
    });
  });

  describe('67-10002 Reem Shaker: refused, credit hours', () => {
    it('is on probation, so every term holds 18 hours', () => {
      const { gpa, academicStanding } = studentFacts(REEM, courses);
      expect(gpa).toBeGreaterThanOrEqual(3.7);
      expect(academicStanding).toBe('Probation');
      expect(allowedCreditHours({ gpa, currentSemester: PLAN_SEMESTER })).toBe(18);
    });

    it('has the 20-hour Bachelor Project left, which a normal student (24) could take', () => {
      const remaining = remainingOf(REEM, courses);
      expect(remaining.map((c) => c.code).sort()).toEqual(['CSEN 6801', ...later].sort());
      expect(remaining.find((c) => c.code === 'CSEN 6801').creditHours).toBe(20);
      expect(allowedCreditHours({ gpa: 2, currentSemester: PLAN_SEMESTER })).toBeGreaterThanOrEqual(
        20,
      );
    });

    it.each([
      ['Winter', (project) => terms(winter(project), spring(...later))],
      ['Spring', (project) => terms(spring(project, ...later))],
      ['Summer', (project) => terms(summer(project), spring(...later))],
    ])('is refused with the project in %s: 20 hours, above 18', async (season, choose) => {
      await expect(create(REEM, courses, choose('CSEN 6801'))).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining(`${season} has `),
      });
      await expect(create(REEM, courses, choose('CSEN 6801'))).rejects.toMatchObject({
        message: expect.stringContaining('above the limit of 18'),
      });
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('is refused with the project left out: it must be assigned', async () => {
      await expect(create(REEM, courses, terms(spring(...later), winter()))).rejects.toMatchObject({
        message: expect.stringContaining('not assigned to a term: CSEN 6801'),
      });
    });
  });

  describe('67-10003 Hossam Ragab: refused, offering season', () => {
    it('has only the four failed Winter-only courses left, and no exit exam', () => {
      const remaining = remainingOf(HOSSAM, courses);
      expect(remaining.map((c) => c.code).sort()).toEqual([...winterOnly, ...later].sort());
      expect(
        remaining.filter((c) => winterOnly.includes(c.code)).every((c) => c.status === 'failed'),
      ).toBe(true);
      expect(
        remaining
          .filter((c) => winterOnly.includes(c.code))
          .every((c) => c.offeringSeasons.join() === 'Winter'),
      ).toBe(true);
      expect(HOSSAM.exitExam).toBeUndefined();
    });

    it('is refused with all four in Winter: 28 hours, Winter holds 24', async () => {
      await expect(
        create(HOSSAM, courses, terms(winter(...winterOnly), spring(...later))),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('Winter has 28 credit hours, above the limit of 24'),
      });
    });

    it('is refused when the fourth is put in Spring or Summer: it is only given in Winter', async () => {
      await expect(
        create(
          HOSSAM,
          courses,
          terms(winter(...winterOnly.slice(0, 3)), spring('CSEN 6714', ...later)),
        ),
      ).rejects.toMatchObject({
        message: expect.stringContaining('CSEN 6714 is not offered in Spring'),
      });
      await expect(
        create(
          HOSSAM,
          courses,
          terms(winter(...winterOnly.slice(0, 3)), spring(...later), summer('CSEN 6714')),
        ),
      ).rejects.toMatchObject({
        message: expect.stringContaining('CSEN 6714 is not offered in Summer'),
      });
    });

    it('is refused with the fourth left out: no exit exam covers it', async () => {
      await expect(
        create(HOSSAM, courses, terms(winter(...winterOnly.slice(0, 3)), spring(...later))),
      ).rejects.toMatchObject({
        message: expect.stringContaining(
          'these remaining courses are not assigned to a term: CSEN 6714',
        ),
      });
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('is not on probation, so Winter holds the normal 24 hours', () => {
      const { gpa, academicStanding } = studentFacts(HOSSAM, courses);
      expect(gpa).toBeLessThan(3.7);
      expect(academicStanding).toBe('Good Academic Standing');
      expect(allowedCreditHours({ gpa, currentSemester: PLAN_SEMESTER })).toBe(24);
    });
  });

  describe('the data is consistent', () => {
    const key = (row) => `${row.academicYear}|${TERM_SEASONS.indexOf(row.season)}`;

    it.each(GRADUATION_PLAN_STUDENTS.map((spec) => [spec.studentId, spec]))(
      '%s: records agree with the student',
      (_id, spec) => {
        const rows = recordRows(spec, courses);
        const facts = studentFacts(spec, courses);
        const byCode = new Map(courses.map((c) => [c.code, c]));

        // GPA, hours and standing come from the grades.
        const graded = rows.filter((r) => r.gradePoint !== undefined);
        const gpa =
          graded.reduce((s, r) => s + r.gradePoint * r.creditHours, 0) /
          graded.reduce((s, r) => s + r.creditHours, 0);
        expect(facts.gpa).toBeCloseTo(gpa, 2);
        expect(facts.completedHours).toBe(
          rows.filter((r) => r.status === 'passed').reduce((s, r) => s + r.creditHours, 0),
        );
        expect(facts.academicStanding).toBe(
          facts.gpa >= 3.7 ? 'Probation' : 'Good Academic Standing',
        );

        // One record per course and term, a grade exactly where a grade belongs.
        const keys = rows.map((r) => `${r.courseCode}|${key(r)}|${r.sitting}`);
        expect(new Set(keys).size).toBe(keys.length);
        for (const row of rows) {
          expect(row.grade !== undefined, row.courseCode).toBe(
            ['passed', 'failed'].includes(row.status),
          );
          // A record is always in a season the course is offered in, and a current course is in Winter 2026/2027.
          expect(byCode.get(row.courseCode).offeringSeasons, row.courseCode).toContain(row.season);
          if (row.status === 'current')
            expect([row.academicYear, row.season]).toEqual(['2026/2027', 'Winter']);
        }

        // A course was taken only after its prerequisites were passed in an EARLIER term.
        const passed = new Map(
          rows.filter((r) => r.status === 'passed').map((r) => [r.courseCode, r]),
        );
        for (const row of rows) {
          for (const prerequisite of byCode.get(row.courseCode).prerequisites) {
            expect(passed.has(prerequisite), `${row.courseCode} needs ${prerequisite}`).toBe(true);
            expect(
              key(passed.get(prerequisite)) < key(row),
              `${prerequisite} before ${row.courseCode}`,
            ).toBe(true);
          }
        }
      },
    );
  });
});

describe('the scenario courses', () => {
  it('are valid catalogue courses with codes that do not clash with either catalogue', () => {
    expect(() => validateSeedCourses(SCENARIO_COURSES)).not.toThrow();
    for (const [, courses] of CATALOGUES) {
      const codes = courses.map((c) => c.code.toLowerCase());
      expect(new Set(codes).size).toBe(codes.length);
    }
  });

  it('give an approved exit exam only to the student whose failed course it covers', () => {
    expect(GRADUATION_PLAN_STUDENTS.filter((s) => s.exitExam).map((s) => s.studentId)).toEqual([
      '67-10001',
    ]);
    for (const [, courses] of CATALOGUES) {
      const failed = remainingOf(LAILA, courses)
        .filter((c) => c.status === 'failed')
        .map((c) => c.code);
      expect(failed).toEqual([LAILA.exitExam.courseCode]);
    }
  });
});
