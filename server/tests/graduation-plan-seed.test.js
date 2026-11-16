import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Term from '../src/models/Term.js';
import { ROLES, TERM_SEASONS } from '../src/config/constants.js';
import {
  buildAcademicHistory,
  findViewableStudent,
  getAcademicHistory,
} from '../src/services/academicHistory.service.js';
import { findLatestTerm } from '../src/services/termLookup.js';
import { SUMMER_MAX_HOURS } from '../src/services/graduationPlan.service.js';
import { createGraduationPlan } from '../src/services/graduationPlanSave.service.js';
import { remainingTerms, termLabel } from '../src/services/graduationPlanRules.js';
import { allowedCreditHours } from '../src/services/creditRules.service.js';
import { validateSeedCourses, courses as seed03Courses } from '../seeds/03-courses.seed.js';
import { EXTRA_HOURS_STUDENTS } from '../seeds/18-graduation-plan-extra-hours.seed.js';
import { evalCourses } from '../seeds/eval/curriculum.js';
import {
  GRADUATION_PLAN_STUDENTS,
  PLAN_TERM_STUDENTS,
  SCENARIO_COURSES,
  recordRows,
  studentFacts,
} from '../seeds/14-graduation-plan-demo.seed.js';

// REQ-103 and REQ-104 demo seed: runs the REAL save service (createGraduationPlan and the plan rules) on the seeded
// students, with the terms an advisor would choose by hand. Only the database calls are mocked; the remaining courses
// come from the real pure history builder. The seed builds the history from whatever catalogue is in the database, so
// every check runs on both catalogues: the evaluation curriculum (npm run seed:eval) and the small catalogue of seed 03.

vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn() },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/services/termLookup.js', () => ({ findLatestTerm: vi.fn() }));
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

// The seed updates a catalogue course that has a scenario code (ensureCourse by code), so a scenario course replaces it.
// REQ-060: both catalogues have CSEN 6801 Bachelor Project, which the demo replaces with its all-season version.
const scenarioCodes = new Set(SCENARIO_COURSES.map((c) => c.code.toLowerCase()));
const withScenarios = (catalogue) => [
  ...catalogue.filter((c) => !scenarioCodes.has(c.code.toLowerCase())),
  ...SCENARIO_COURSES,
];
const CATALOGUES = [
  ['evaluation curriculum', withScenarios(evalCourses)],
  ['seed 03 catalogue', withScenarios(seed03Courses)],
];
const [, EVAL_COURSES] = CATALOGUES[0];

// The courses a CS student's remaining list is made from: the same filter as getAcademicHistory.
const inCatalogue = (c) => c.majors.includes('CSEN') && ['core', 'huma'].includes(c.type);
const semesterOf = (c) =>
  (c.recommendedSemesters.find((s) => s.major === 'CSEN') ?? c.recommendedSemesters[0]).semester;
const hoursOf = (list) => list.reduce((sum, c) => sum + c.creditHours, 0);

const chain = (value) => {
  const query = { select: () => query, sort: () => query, lean: async () => value };
  return query;
};

// One term as the advisor chooses it; a term with no course is left out.
const term = (season, semester, ...courseCodes) => ({ season, semester, courseCodes });
const terms = (...list) => list.filter((t) => t.courseCodes.length > 0);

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
  // The latest academic term is a Winter: the Summer of the current semester is not ahead of anybody.
  findLatestTerm.mockResolvedValue({ season: 'Winter', academicYear: '2027/2028' });
  GraduationPlan.findOne.mockReturnValue(chain(null));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
  Term.findOne.mockReturnValue(chain(null)); // no Term document for a plan term: no extra hours
  GraduationPlan.create.mockImplementation(async (doc) => ({ _id: id(0x701), ...doc }));
});

describe.each(CATALOGUES)('on the %s', (_name, courses) => {
  // The courses of the later semesters are not taken yet, so they are left to plan: semester 9 (Winter) and 10 (Spring).
  const later = courses.filter((c) => inCatalogue(c) && semesterOf(c) > 8);
  const later9 = later.filter((c) => semesterOf(c) === 9);
  const later10 = later.filter((c) => semesterOf(c) === 10);
  const codes = (list) => list.map((c) => c.code);
  const winterOnly = ['CSEN 6711', 'CSEN 6712', 'CSEN 6713', 'CSEN 6714'];
  // Winter 9 holds 24 hours (18 on probation): the four Winter-only courses are 16 hours, the semester 9 courses more.
  const allFourInWinter = 16 + hoursOf(later9);

  describe('67-10001 Laila Mansour: good, with an exit exam', () => {
    it('is in semester 8 and has the four Winter-only courses left, one of them failed', () => {
      expect(LAILA.currentSemester).toBe(8);
      const remaining = remainingOf(LAILA, courses);
      expect(remaining.map((c) => c.code).sort()).toEqual([...winterOnly, ...codes(later)].sort());
      expect(remaining.filter((c) => c.status === 'failed').map((c) => c.code)).toEqual([
        'CSEN 6714',
      ]);
    });

    it('has Winter 9, Spring 10 and Summer 10 ahead', () => {
      expect(remainingTerms(LAILA.currentSemester, 'Winter').map(termLabel)).toEqual([
        'Winter 9',
        'Spring 10',
        'Summer 10',
      ]);
    });

    it('saves the plan with three Winter-only courses in Winter 9 and the later courses in their own terms', async () => {
      ExitExamRequest.findOne.mockReturnValue(
        chain({ _id: EXIT_EXAM_ID, courseCode: 'CSEN 6714' }),
      );

      const plan = await create(
        LAILA,
        courses,
        terms(
          term('Winter', 9, 'CSEN 6711', 'CSEN 6712', 'CSEN 6713', ...codes(later9)),
          term('Spring', 10, ...codes(later10)),
        ),
      );

      expect(plan.status).toBe('draft');
      expect(plan.terms[0]).toEqual({
        order: 1,
        season: 'Winter',
        semester: 9,
        courseCodes: ['CSEN 6711', 'CSEN 6712', 'CSEN 6713', ...codes(later9)].sort(),
        creditHours: 12 + hoursOf(later9),
      });
      expect(plan.terms.flatMap((t) => t.courseCodes).sort()).toEqual(
        [...codes(later), 'CSEN 6711', 'CSEN 6712', 'CSEN 6713'].sort(),
      );
    });

    it('saves an unfinished plan: CSEN 6714 and the later courses may stay unassigned', async () => {
      const plan = await create(LAILA, courses, [term('Winter', 9, 'CSEN 6711')]);

      expect(plan.terms).toEqual([
        {
          order: 1,
          season: 'Winter',
          semester: 9,
          courseCodes: ['CSEN 6711'],
          creditHours: 4,
        },
      ]);
    });

    it.runIf(allFourInWinter > 24)(
      'is refused when all four are put in Winter 9 next to the semester 9 courses: above 24 hours',
      async () => {
        await expect(
          create(LAILA, courses, [term('Winter', 9, ...winterOnly, ...codes(later9))]),
        ).rejects.toMatchObject({
          statusCode: 400,
          message: expect.stringContaining(
            `Winter 9 has ${allFourInWinter} credit hours, which is above its limit of 24 credit hours`,
          ),
        });
      },
    );
  });

  describe('67-10002 Reem Shaker: refused, credit hours', () => {
    it('is on probation, so Winter and Spring hold 18 hours', () => {
      const { gpa, academicStanding } = studentFacts(REEM, courses);
      expect(gpa).toBeGreaterThanOrEqual(3.7);
      expect(academicStanding).toBe('Probation');
      expect(allowedCreditHours({ gpa, currentSemester: 9 })).toBe(18);
      expect(allowedCreditHours({ gpa, currentSemester: 10 })).toBe(18);
    });

    it('has the 20-hour Bachelor Project left, which a normal student (24) could take', () => {
      const remaining = remainingOf(REEM, courses);
      expect(remaining.map((c) => c.code).sort()).toEqual(['CSEN 6801', ...codes(later)].sort());
      expect(remaining.find((c) => c.code === 'CSEN 6801').creditHours).toBe(20);
      expect(allowedCreditHours({ gpa: 2, currentSemester: 9 })).toBeGreaterThanOrEqual(20);
    });

    it.each([
      ['Winter', 9, 18],
      ['Spring', 10, 18],
      ['Summer', 10, 12],
    ])(
      'is refused with the project in %s %i: 20 hours, above %i',
      async (season, semester, limit) => {
        await expect(
          create(REEM, courses, [term(season, semester, 'CSEN 6801')]),
        ).rejects.toMatchObject({
          statusCode: 400,
          message: expect.stringContaining(
            `${season} ${semester} has 20 credit hours, which is above its limit of ${limit} credit hours`,
          ),
        });
        expect(GraduationPlan.create).not.toHaveBeenCalled();
      },
    );

    it('saves a plan that leaves the project out: it is an unfinished draft', async () => {
      const plan = await create(REEM, courses, terms(term('Spring', 10, ...codes(later10))));
      expect(plan.status).toBe('draft');
    });
  });

  describe('67-10003 Hossam Ragab: refused, offering season', () => {
    it('has only the four failed Winter-only courses left, and no exit exam', () => {
      const remaining = remainingOf(HOSSAM, courses);
      expect(remaining.map((c) => c.code).sort()).toEqual([...winterOnly, ...codes(later)].sort());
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

    it('saves the four in Winter 9: 16 hours, the only Winter ahead', async () => {
      const plan = await create(HOSSAM, courses, [term('Winter', 9, ...winterOnly)]);
      expect(plan.terms).toEqual([
        { order: 1, season: 'Winter', semester: 9, courseCodes: winterOnly, creditHours: 16 },
      ]);
    });

    it('is refused when CSEN 6714 is put in Spring 10 or Summer 10: it is only given in Winter', async () => {
      await expect(
        create(HOSSAM, courses, [
          term('Winter', 9, ...winterOnly.slice(0, 3)),
          term('Spring', 10, 'CSEN 6714'),
        ]),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('CSEN 6714 is not offered in Spring'),
      });
      await expect(
        create(HOSSAM, courses, [
          term('Winter', 9, ...winterOnly.slice(0, 3)),
          term('Summer', 10, 'CSEN 6714'),
        ]),
      ).rejects.toMatchObject({
        message: expect.stringContaining('CSEN 6714 is not offered in Summer'),
      });
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('is refused with a term that is not ahead of him', async () => {
      await expect(create(HOSSAM, courses, [term('Winter', 7, 'CSEN 6711')])).rejects.toMatchObject(
        {
          statusCode: 400,
          message: expect.stringContaining('Winter 7 is not one of the remaining terms'),
        },
      );
    });

    it('is not on probation, so Winter 9 holds the normal 24 hours', () => {
      const { gpa, academicStanding } = studentFacts(HOSSAM, courses);
      expect(gpa).toBeLessThan(3.7);
      expect(academicStanding).toBe('Good Academic Standing');
      expect(allowedCreditHours({ gpa, currentSemester: 9 })).toBe(24);
    });

    it.runIf(allFourInWinter > 24)(
      'is refused with the four and the semester 9 courses together in Winter 9: above 24 hours',
      async () => {
        await expect(
          create(HOSSAM, courses, [term('Winter', 9, ...winterOnly, ...codes(later9))]),
        ).rejects.toMatchObject({
          message: expect.stringContaining(
            `Winter 9 has ${allFourInWinter} credit hours, which is above its limit of 24 credit hours`,
          ),
        });
      },
    );
  });

  describe('the data is consistent', () => {
    const key = (row) => `${row.academicYear}|${TERM_SEASONS.indexOf(row.season)}`;

    it.each(
      [...GRADUATION_PLAN_STUDENTS, ...PLAN_TERM_STUDENTS].map((spec) => [spec.studentId, spec]),
    )('%s: records agree with the student', (_id, spec) => {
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
        // A record is always in a season the course is offered in.
        expect(byCode.get(row.courseCode).offeringSeasons, row.courseCode).toContain(row.season);
        // A current course of a student who is in Winter is in Winter 2026/2027 (a course not given in Winter, such as
        // a Spring-only semester 10 course, is moved to a term of a season it is given in).
        if (
          row.status === 'current' &&
          !spec.currentSeason &&
          byCode.get(row.courseCode).offeringSeasons.includes('Winter')
        ) {
          expect([row.academicYear, row.season]).toEqual(['2026/2027', 'Winter']);
        }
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
    });
  });
});

describe('the students of other semesters and seasons (67-10004 to 67-10008)', () => {
  const [NADINE, YOUSSEF, MARIAM, OMAR, SALMA] = PLAN_TERM_STUDENTS;
  // The season of the student: the Spring and Summer students were seeded to be in that season now.
  const termsOf = (spec) =>
    remainingTerms(spec.currentSemester, spec.currentSeason ?? 'Winter').map(termLabel);
  const remainingCodes = (spec) =>
    remainingOf(spec, EVAL_COURSES)
      .map((c) => c.code)
      .sort();

  it('has the students the documentation lists', () => {
    expect(PLAN_TERM_STUDENTS.map((s) => s.studentId)).toEqual([
      '67-10004',
      '67-10005',
      '67-10006',
      '67-10007',
      '67-10008',
      '67-10009',
      '67-10010',
      '67-10011',
      '67-10012',
      '67-10013',
      '67-10014',
    ]);
  });

  it('67-10014 has extra hours, and an exit exam for CSEN 6751, which CSEN 6752 needs', async () => {
    const karim = PLAN_TERM_STUDENTS.find((s) => s.studentId === '67-10014');
    expect(karim.extraHours).toEqual({ hours: 4 });
    expect(karim.exitExam.courseCode).toBe('CSEN 6751');

    const remaining = remainingOf(karim, EVAL_COURSES);
    expect(remaining.find((c) => c.code === 'CSEN 6751').status).toBe('failed');
    expect(remaining.find((c) => c.code === 'CSEN 6752').prerequisites).toEqual(['CSEN 6751']);
    expect(termsOf(karim)).toEqual(['Spring 10', 'Summer 10', 'Winter 11']);

    // CSEN 6751 stays without a term (the exit exam covers it), so the course that needs it is refused for now.
    await expect(
      create(karim, EVAL_COURSES, [term('Spring', 10, 'CSEN 6752')]),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining(
        'CSEN 6752 needs CSEN 6751, which is not placed in an earlier term',
      ),
    });
  });

  it('67-10013 has no remaining course, so there is nothing to plan, on every catalogue', () => {
    const hala = PLAN_TERM_STUDENTS.find((s) => s.studentId === '67-10013');
    expect(hala.currentSemester).toBe(10);
    for (const [, courses] of CATALOGUES) {
      expect(remainingOf(hala, courses)).toEqual([]);
    }
  });

  describe('the special cases in Winter', () => {
    const byId = (studentId) => PLAN_TERM_STUDENTS.find((s) => s.studentId === studentId);
    const [TAREK, DINA, HANY, RANA] = ['67-10009', '67-10010', '67-10011', '67-10012'].map(byId);

    it('67-10009 is on probation only: no exit exam, no extra hours, no failed course', () => {
      const { gpa, academicStanding } = studentFacts(TAREK, EVAL_COURSES);
      expect(gpa).toBeGreaterThanOrEqual(3.7);
      expect(academicStanding).toBe('Probation');
      expect(TAREK.exitExams).toBeUndefined();
      expect(TAREK.extraHours).toBeUndefined();
      expect(remainingOf(TAREK, EVAL_COURSES).some((c) => c.status === 'failed')).toBe(false);
      expect(allowedCreditHours({ gpa, currentSemester: 8 })).toBe(18);
      expect(termsOf(TAREK)).toEqual(termsOf(OMAR));
    });

    it('67-10010 has a rejected and then an approved exit exam for her two failed courses', () => {
      expect(DINA.exitExams.map((e) => e.courseCode)).toEqual(['CSEN 6711', 'CSEN 6712']);
      expect(DINA.exitExams.map((e) => e.status ?? 'approved')).toEqual(['rejected', 'approved']);
      expect(new Date(DINA.exitExams[1].decidedOn) > new Date(DINA.exitExams[0].decidedOn)).toBe(
        true,
      );
      const failed = remainingOf(DINA, EVAL_COURSES)
        .filter((c) => c.status === 'failed')
        .map((c) => c.code)
        .sort();
      expect(failed).toEqual(['CSEN 6711', 'CSEN 6712']);
      expect(termsOf(DINA)).toEqual(termsOf(OMAR));
    });

    it('67-10011 has approved extra hours and the project left for Spring 10 and Summer 10', () => {
      expect(HANY.extraHours).toEqual({ hours: 3 });
      expect(remainingCodes(HANY)).toEqual(
        expect.arrayContaining(['CSEN 6721', 'CSEN 6722', 'CSEN 6801']),
      );
      expect(termsOf(HANY)).toEqual(['Spring 10', 'Summer 10', 'Winter 11']);
    });

    it('67-10012 has CSEN 6733 left together with both of its prerequisites', () => {
      const remaining = remainingOf(RANA, EVAL_COURSES);
      const codes = remaining.map((c) => c.code);
      expect(codes).toEqual(expect.arrayContaining(['CSEN 6731', 'CSEN 6732', 'CSEN 6733']));
      const target = remaining.find((c) => c.code === 'CSEN 6733');
      expect(target.prerequisites.sort()).toEqual(['CSEN 6731', 'CSEN 6732']);
      expect(termsOf(RANA)).toEqual(termsOf(OMAR));
    });

    it('67-10012 is refused when CSEN 6733 is in the same term as a prerequisite, and accepted after both', async () => {
      await expect(
        create(RANA, EVAL_COURSES, [term('Spring', 8, 'CSEN 6731', 'CSEN 6732', 'CSEN 6733')]),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('CSEN 6733 must come after its prerequisite CSEN 6731'),
      });

      const plan = await create(RANA, EVAL_COURSES, [
        term('Spring', 8, 'CSEN 6731', 'CSEN 6732'),
        term('Summer', 8, 'CSEN 6733'),
      ]);
      expect(plan.terms.map((t) => t.courseCodes)).toEqual([
        ['CSEN 6731', 'CSEN 6732'],
        ['CSEN 6733'],
      ]);
    });
  });

  it('67-10004, semester 4 in Spring: the plan starts with Summer 4 and covers the next 3 terms', () => {
    expect(NADINE.currentSemester).toBe(4);
    expect(termsOf(NADINE)).toEqual(['Summer 4', 'Winter 5', 'Spring 6']);
  });

  it('67-10005, semester 6 in Spring: the plan starts with Summer 6 and covers the next 3 terms', () => {
    expect(termsOf(YOUSSEF)).toEqual(['Summer 6', 'Winter 7', 'Spring 8']);
  });

  it('67-10006, semester 8 in Spring: the plan starts with Summer 8 and covers the next 3 terms', () => {
    expect(termsOf(MARIAM)).toEqual(['Summer 8', 'Winter 9', 'Spring 10']);
  });

  it('67-10007, semester 7 in Winter: no Summer 7 follows, the plan starts with Spring 8', () => {
    expect(termsOf(OMAR)).toEqual(['Spring 8', 'Summer 8', 'Winter 9']);
  });

  it('67-10008, semester 8 in Summer: Summer 8 is now, the plan starts with Winter 9 and has 3 terms', () => {
    expect(termsOf(SALMA)).toEqual(['Winter 9', 'Spring 10', 'Summer 10']);
  });

  it('67-10006 and 67-10008 are behind: CSEN 702 failed and CSEN 703, 6721 and 6722 not taken', () => {
    for (const spec of [MARIAM, SALMA]) {
      const remaining = remainingOf(spec, EVAL_COURSES);
      expect(remainingCodes(spec)).toEqual(
        expect.arrayContaining(['CSEN 702', 'CSEN 703', 'CSEN 6721', 'CSEN 6722']),
      );
      expect(remaining.find((c) => c.code === 'CSEN 702').status).toBe('failed');
    }
  });

  it('the two 7-hour courses left to Mariam do not fit in a Summer of 10 hours', () => {
    const [first, second] = ['CSEN 6721', 'CSEN 6722'].map((code) =>
      SCENARIO_COURSES.find((c) => c.code === code),
    );
    expect(first.creditHours + second.creditHours).toBe(14);
    expect(first.creditHours + second.creditHours).toBeGreaterThan(SUMMER_MAX_HOURS);
    expect(first.creditHours).toBeLessThanOrEqual(SUMMER_MAX_HOURS);
  });

  it('67-10007 has CSEN 6721, 6722 and the Bachelor Project left, and 67-10008 is taking the project now', () => {
    expect(remainingCodes(OMAR)).toEqual(
      expect.arrayContaining(['CSEN 6721', 'CSEN 6722', 'CSEN 6801']),
    );
    expect(remainingCodes(SALMA)).not.toContain('CSEN 6801');
    const current = recordRows(SALMA, EVAL_COURSES).find((r) => r.courseCode === 'CSEN 6801');
    expect(current).toMatchObject({
      status: 'current',
      academicYear: '2026/2027',
      season: 'Summer',
    });
  });

  // REQ-108 and REQ-109: the requests the seed creates follow the same rules as the app.
  describe('the exit exam requests', () => {
    const ALL = [...GRADUATION_PLAN_STUDENTS, ...PLAN_TERM_STUDENTS];
    const examsOf = (s) => [...(s.exitExam ? [s.exitExam] : []), ...(s.exitExams ?? [])];
    const statusOf = (exam) => exam.status ?? 'approved';

    it.each(ALL.map((s) => [s.studentId, s]))(
      '%s has at most one approved exit exam, each for a failed remaining course',
      (_id, student) => {
        const exams = examsOf(student);
        expect(exams.filter((e) => statusOf(e) === 'approved').length).toBeLessThanOrEqual(1);
        const failed = remainingOf(student, EVAL_COURSES)
          .filter((c) => c.status === 'failed')
          .map((c) => c.code);
        for (const exam of exams) expect(failed).toContain(exam.courseCode);
      },
    );

    it('shows every status: a pending request for the Coordinator and a rejected one with a note', () => {
      const byStatus = (status) =>
        ALL.filter((s) => examsOf(s).some((e) => statusOf(e) === status)).map((s) => s.studentId);
      expect(byStatus('pending')).toEqual(['67-10006']);
      expect(byStatus('rejected')).toEqual(['67-10008', '67-10010']);
      for (const exam of ALL.flatMap(examsOf).filter((e) => statusOf(e) === 'rejected')) {
        expect(exam.responseNote).toBeTruthy();
      }
    });
  });
});

describe('the extra hours demo (seed 18)', () => {
  const [KARIM, DALIA, YARA] = EXTRA_HOURS_STUDENTS;
  const counts = (request) =>
    (request.status ?? 'approved') === 'approved' &&
    ['paid', 'deferred_to_next_installment'].includes(request.settlement);

  it('has four students: three in semester 7 and one in semester 5', () => {
    expect(EXTRA_HOURS_STUDENTS.map((s) => [s.studentId, s.currentSemester])).toEqual([
      ['67-30001', 7],
      ['67-30002', 7],
      ['67-30003', 5],
      ['67-30004', 7],
    ]);
  });

  it('67-30004 has a request that counts in each of the three plan terms', () => {
    const omar = EXTRA_HOURS_STUDENTS.find((s) => s.studentId === '67-30004');
    expect(omar.requests.map((r) => r.termIndex)).toEqual([0, 1, 2]);
    expect(omar.requests.every(counts)).toBe(true);
  });

  it('67-30001 has two requests for the same term, one paid and one deferred, both approved', () => {
    expect(KARIM.requests).toHaveLength(2);
    expect(new Set(KARIM.requests.map((r) => r.termIndex)).size).toBe(1);
    expect(KARIM.requests.map((r) => r.settlement)).toEqual(['paid', 'deferred_to_next_installment']);
    expect(KARIM.requests.every(counts)).toBe(true);
  });

  it('67-30002 has one request that counts and two that do not (awaiting the payment choice, pending)', () => {
    expect(DALIA.requests.filter(counts)).toHaveLength(1);
    expect(DALIA.requests.filter((r) => !counts(r))).toHaveLength(2);
    expect(DALIA.requests.some((r) => r.settlement === 'awaiting_payment_choice')).toBe(true);
    expect(DALIA.requests.some((r) => r.status === 'pending')).toBe(true);
  });

  it('67-30003 has two requests that count, for two different terms', () => {
    expect(YARA.requests.every(counts)).toBe(true);
    expect(new Set(YARA.requests.map((r) => r.termIndex)).size).toBe(2);
  });

  it('every request is for one of the 3 plan terms', () => {
    for (const student of EXTRA_HOURS_STUDENTS) {
      for (const request of student.requests) {
        expect(request.termIndex).toBeGreaterThanOrEqual(0);
        expect(request.termIndex).toBeLessThan(3);
      }
    }
  });
});

describe('the scenario courses', () => {
  it('are valid catalogue courses with codes that do not clash with either catalogue', () => {
    expect(() => validateSeedCourses(SCENARIO_COURSES)).not.toThrow();
    // only the bachelor project (REQ-060) is in both: the scenario version replaces the catalogue one
    for (const catalogue of [evalCourses, seed03Courses]) {
      const shared = SCENARIO_COURSES.filter((c) => catalogue.some((k) => k.code.toLowerCase() === c.code.toLowerCase()));
      expect(shared.map((c) => c.code)).toEqual(['CSEN 6801']);
    }
    for (const [, courses] of CATALOGUES) {
      const codes = courses.map((c) => c.code.toLowerCase());
      expect(new Set(codes).size).toBe(codes.length);
    }
  });

  it('are the four Winter-only courses of 4 hours, the all-season courses, the prerequisite courses and the project', () => {
    const summary = SCENARIO_COURSES.map((c) => [
      c.code,
      c.creditHours,
      c.offeringSeasons.join('/'),
    ]);
    expect(summary).toEqual([
      ['CSEN 6711', 4, 'Winter'],
      ['CSEN 6712', 4, 'Winter'],
      ['CSEN 6713', 4, 'Winter'],
      ['CSEN 6714', 4, 'Winter'],
      ['CSEN 6721', 7, 'Winter/Spring/Summer'],
      ['CSEN 6722', 7, 'Winter/Spring/Summer'],
      ['CSEN 6731', 4, 'Winter/Spring/Summer'],
      ['CSEN 6732', 4, 'Winter/Spring/Summer'],
      ['CSEN 6733', 4, 'Winter/Spring/Summer'],
      ['CSEN 6751', 4, 'Winter/Spring/Summer'],
      ['CSEN 6752', 4, 'Winter/Spring/Summer'],
      ['CSEN 6801', 20, 'Winter/Spring/Summer'],
    ]);
  });

  it('CSEN 6733 needs two prerequisites, both scenario courses listed before it', () => {
    const codes = SCENARIO_COURSES.map((c) => c.code);
    const target = SCENARIO_COURSES.find((c) => c.code === 'CSEN 6733');
    expect(target.prerequisites).toEqual(['CSEN 6731', 'CSEN 6732']);
    for (const prerequisite of target.prerequisites) {
      expect(codes.indexOf(prerequisite)).toBeGreaterThanOrEqual(0);
      expect(codes.indexOf(prerequisite)).toBeLessThan(codes.indexOf('CSEN 6733'));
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
