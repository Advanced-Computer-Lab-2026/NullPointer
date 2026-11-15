import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import { COURSE_CODE_REGEX, STUDENT_ID_REGEX } from '../src/config/constants.js';
import { computeEligibleCourses } from '../src/services/eligibleCourses.service.js';
import {
  catalogueCourse,
  demoCourses,
  extraCohorts,
} from '../seeds/02-schedule-template-demo.seed.js';
import { courses as catalogueSeedCourses } from '../seeds/03-courses.seed.js';
import { studentAccounts } from '../seeds/01-users.seed.js';
import { evalCourses } from '../seeds/eval/curriculum.js';
import {
  DEMO_COURSES,
  DEMO_STUDENTS,
  GROUP_COURSES,
  GROUP_SPECS,
  KEYS,
  KEY_COURSES,
  NOT_OFFERED_IN_SPRING,
  SPRING_OFFERINGS,
  SPRING_TERM,
  assertOfferingsAllowSeason,
  demoSlots,
  recordRows,
  springOfferings,
} from '../seeds/14-eligible-courses-demo.seed.js';

// REQ-070 demo seed: checks the scenario table against the real eligibility rules and the real schemas.
// No database is used: the seed's pure data feeds computeEligibleCourses directly.
const oid = () => new mongoose.Types.ObjectId();
const codes = (items) => items.map((item) => item.code);
const SPRING = { academicYear: SPRING_TERM.academicYear, season: SPRING_TERM.season };

// What `student` sees in Spring 2026/2027 among the given offerings.
const eligible = (records, offerings = springOfferings(), currentSemester = 5) =>
  codes(
    computeEligibleCourses({
      student: { major: 'CS', currentSemester },
      term: SPRING,
      offerings,
      records,
    }),
  );

// The real Spring 2026/2027 offerings of seed 02, with the course data they have once seeds 02 and 03 have run:
// MATH 203, PHYS 202, ENGD 301 and ELCT 201 are created first by the Winter cohort (Winter only); CSEN 202 is then
// reset by the catalogue seed (Winter and Spring, prerequisite CSEN 102).
const springCohort = extraCohorts.find((cohort) => cohort.season === 'Spring');
const catalogue = new Map(catalogueSeedCourses.map((course) => [course.code, course]));
const realSpringOfferings = springCohort.courses.map((row) => ({
  _id: `real-offering-${row[0]}`,
  isPublished: true,
  instructors: ['Demo Instructor'],
  slots: [],
  course: catalogue.get(row[0]) ?? catalogueCourse(row, springCohort.eligibleGroups, ['Winter']),
}));

describe('REQ-070 demo seed: expected courses in Spring 2026/2027', () => {
  // Written out in full (not read from the seed), so a wrong expectation in the seed is caught.
  it.each([
    ['64-14001', []],
    ['64-14002', []],
    ['64-14003', []],
    // A failed or unattended course that passes the rules is listed too (PM decision).
    ['64-14004', ['CSEN 937', 'CSEN 938']],
    ['64-14005', []],
    ['64-14006', []],
    ['64-14007', ['CSEN 954', 'CSEN 955', 'CSEN 958', 'CSEN 959']],
  ])('%s sees the expected courses', (studentId, expected) => {
    const student = DEMO_STUDENTS.find((s) => s.studentId === studentId);
    expect(eligible(recordRows(student), springOfferings(), student.currentSemester)).toEqual(
      expected,
    );
    expect(student.expected).toEqual(expected);
  });

  it('five scenario students see none, 64-14004 sees its two mandatory courses and 64-14007 sees four', () => {
    const results = Object.fromEntries(
      DEMO_STUDENTS.map((s) => [
        s.studentId,
        eligible(recordRows(s), springOfferings(), s.currentSemester),
      ]),
    );
    for (const id of ['64-14001', '64-14002', '64-14003', '64-14005', '64-14006']) {
      expect(results[id]).toEqual([]);
    }
    expect(results['64-14004']).toEqual(['CSEN 937', 'CSEN 938']);
    expect(results['64-14007']).toEqual(['CSEN 954', 'CSEN 955', 'CSEN 958', 'CSEN 959']);
  });

  it('no real Spring offering of seed 02 becomes eligible for a demo student', () => {
    expect(realSpringOfferings.map((o) => o.course.code)).toEqual(
      springCohort.courses.map((row) => row[0]),
    );
    const all = [...springOfferings(), ...realSpringOfferings];
    for (const student of DEMO_STUDENTS) {
      expect(eligible(recordRows(student), all, student.currentSemester)).toEqual(student.expected);
    }
  });

  it('each scenario is empty for its own single reason', () => {
    // Remove the reason and the courses of that group appear (the group needs only its key).
    const records = (studentId, drop) =>
      recordRows(DEMO_STUDENTS.find((s) => s.studentId === studentId)).filter(
        (r) => !drop.includes(r.courseCode),
      );
    // 14001: forget the completed courses -> CSEN 931, 932 appear.
    expect(eligible(records('64-14001', ['CSEN 931', 'CSEN 932']))).toEqual([
      'CSEN 931',
      'CSEN 932',
    ]);
    // 14002: give the student the key -> CSEN 933, 934 appear.
    expect(
      eligible([...recordRows(DEMO_STUDENTS[1]), ...recordRows({ records: [[KEYS.B, 'passed']] })]),
    ).toEqual(['CSEN 933', 'CSEN 934']);
    // 14004: its failed and unattended courses are mandatory but still eligible, with or without those attempts.
    expect(eligible(records('64-14004', ['CSEN 937', 'CSEN 938']))).toEqual([
      'CSEN 937',
      'CSEN 938',
    ]);
    // 14005: forget the current attempts -> the courses appear (a course being taken now is never listed).
    expect(eligible(records('64-14005', ['CSEN 939', 'CSEN 940']))).toEqual([
      'CSEN 939',
      'CSEN 940',
    ]);
    // 14003 stays empty for the offering, not for the records: both offerings are unpublished.
    expect(
      springOfferings()
        .filter((o) => ['CSEN 935', 'CSEN 936'].includes(o.course.code))
        .every((o) => !o.isPublished),
    ).toBe(true);
    // 14006 stays empty because group F is not offered this term at all (Winter-only courses get no Spring offering).
    const offered = springOfferings().map((o) => o.course.code);
    expect(offered).not.toContain('CSEN 941');
    expect(offered).not.toContain('CSEN 942');
    expect(
      GROUP_COURSES.filter((c) => ['CSEN 941', 'CSEN 942'].includes(c.code)).map(
        (c) => c.offeringSeasons,
      ),
    ).toEqual([['Winter'], ['Winter']]);
  });

  it('64-14007 sees 8 group G offerings this term (no CSEN 957) and CSEN 954, 955, 958 and 959 eligible', () => {
    const groupG = springOfferings()
      .map((o) => o.course.code)
      .filter((code) => /^CSEN 95/.test(code));
    expect(groupG).toEqual([
      'CSEN 951',
      'CSEN 952',
      'CSEN 953',
      'CSEN 954',
      'CSEN 955',
      'CSEN 956',
      'CSEN 958',
      'CSEN 959',
    ]);
    const seven = DEMO_STUDENTS.find((s) => s.studentId === '64-14007');
    expect(eligible(recordRows(seven))).toEqual(['CSEN 954', 'CSEN 955', 'CSEN 958', 'CSEN 959']);
  });
});

describe('REQ-070 demo seed: real students never see the demo courses', () => {
  it('a student with no key sees none, even with history and every group course passed', () => {
    const ordinary = [
      ['CSEN 102', 'passed'],
      ['MATH 101', 'passed'],
      ['HUMA 101', 'passed'],
      ['CSEN 202', 'current'],
    ].map(([courseCode, status]) => ({
      courseCode,
      courseName: courseCode,
      creditHours: 6,
      academicYear: '2025/2026',
      season: 'Winter',
      sitting: 'regular',
      status,
      grade: status === 'passed' ? 'B' : undefined,
    }));
    expect(eligible(ordinary)).toEqual([]);
    expect(eligible([])).toEqual([]);

    const everyGroupCoursePassed = GROUP_COURSES.map((course) => ({
      ...ordinary[0],
      courseCode: course.code,
      courseName: course.name,
    }));
    expect(eligible([...ordinary, ...everyGroupCoursePassed])).toEqual([]);
  });

  it('every seeded original advising student (no key) sees none', () => {
    const originals = studentAccounts.filter((a) => a.role === 'advising_student');
    expect(originals).toHaveLength(10);
    for (const account of originals) {
      expect(eligible([], springOfferings(), account.currentSemester)).toEqual([]);
    }
  });
});

describe('REQ-070 demo seed: data matches the design', () => {
  it('uses the term open for advising and never defines a term of its own', () => {
    expect(SPRING_TERM).toEqual({ academicYear: '2026/2027', season: 'Spring' });
  });

  it('has 7 key courses and 21 group courses; 18 group courses are offered in Spring, 3 Winter-only are not', () => {
    expect(KEY_COURSES.map((c) => c.code)).toEqual(Object.values(KEYS));
    expect(GROUP_COURSES).toHaveLength(21);
    expect(DEMO_COURSES).toHaveLength(28);
    const offered = SPRING_OFFERINGS.map((o) => o.code);
    expect(offered).toHaveLength(18);
    for (const key of Object.values(KEYS)) expect(offered).not.toContain(key);
    expect(NOT_OFFERED_IN_SPRING).toEqual(['CSEN 941', 'CSEN 942', 'CSEN 957']);
    for (const code of NOT_OFFERED_IN_SPRING) expect(offered).not.toContain(code);
    expect(offered).toEqual(
      GROUP_COURSES.map((c) => c.code).filter((code) => !NOT_OFFERED_IN_SPRING.includes(code)),
    );
    for (const key of KEY_COURSES) expect(key.offeringSeasons).toEqual(['Winter']);
  });

  it('every Spring offering is of a course whose catalogue seasons include Spring (no contradictory data)', () => {
    for (const { code } of SPRING_OFFERINGS) {
      expect(DEMO_COURSES.find((c) => c.code === code).offeringSeasons).toContain('Spring');
    }
    expect(() => assertOfferingsAllowSeason()).not.toThrow();
  });

  it('the seed guard throws a clear error for an offering whose course is not given in that season', () => {
    expect(() => assertOfferingsAllowSeason([{ code: 'CSEN 941', isPublished: true }])).toThrow(
      /CSEN 941 would be offered in Spring but the catalogue does not offer it in Spring/,
    );
    expect(() =>
      assertOfferingsAllowSeason([
        { code: 'CSEN 941' },
        { code: 'CSEN 957' },
        { code: 'CSEN 958' },
      ]),
    ).toThrow(/CSEN 941, CSEN 957 would be offered in Spring/);
    expect(() => assertOfferingsAllowSeason([{ code: 'CSEN 999' }])).toThrow(/CSEN 999/); // unknown course
    expect(() =>
      assertOfferingsAllowSeason([{ code: 'CSEN 941' }], DEMO_COURSES, 'Winter'),
    ).not.toThrow();
  });

  it('every group course needs its group key; only CSEN 952 also needs the key of group B', () => {
    for (const spec of GROUP_SPECS) {
      const course = GROUP_COURSES.find((c) => c.code === spec.code);
      expect(course.prerequisites[0]).toBe(KEYS[spec.group]);
      expect(course.prerequisites.length).toBe(spec.code === 'CSEN 952' ? 2 : 1);
    }
    expect(GROUP_COURSES.find((c) => c.code === 'CSEN 952').prerequisites).toEqual([
      KEYS.G,
      KEYS.B,
    ]);
  });

  it('only CSEN 935, 936 and 956 are unpublished; only CSEN 941, 942 and 957 are Winter-only (and not offered)', () => {
    expect(SPRING_OFFERINGS.filter((o) => !o.isPublished).map((o) => o.code)).toEqual([
      'CSEN 935',
      'CSEN 936',
      'CSEN 956',
    ]);
    expect(
      GROUP_COURSES.filter((c) => !c.offeringSeasons.includes('Spring')).map((c) => c.code),
    ).toEqual(['CSEN 941', 'CSEN 942', 'CSEN 957']);
    for (const course of GROUP_COURSES.filter((c) => c.offeringSeasons.includes('Spring'))) {
      expect(course.offeringSeasons).toContain('Spring');
    }
  });

  it('every code is valid, unique and clashes with no other seeded course', () => {
    const own = DEMO_COURSES.map((c) => c.code.toLowerCase());
    expect(new Set(own).size).toBe(own.length);
    const others = new Set(
      [...catalogueSeedCourses, ...demoCourses, ...evalCourses].map((c) => c.code.toLowerCase()),
    );
    for (const cohort of extraCohorts)
      for (const row of cohort.courses) others.add(row[0].toLowerCase());
    for (const course of DEMO_COURSES) {
      expect(course.code).toMatch(COURSE_CODE_REGEX);
      expect(others.has(course.code.toLowerCase())).toBe(false);
    }
  });

  it('every course is a valid elective for CSEN and its prerequisites exist', async () => {
    const all = DEMO_COURSES.map((c) => c.code);
    for (const course of DEMO_COURSES) {
      await new Course(course).validate();
      expect(course.type).toBe('elective');
      expect(course.majors).toEqual(['CSEN']);
      expect(course.recommendedSemesters).toEqual([{ major: 'CSEN', semester: 5 }]);
      for (const code of course.prerequisites) expect(all).toContain(code);
    }
  });

  it('every offering is a valid Offering for CS semesters 5 and 6', async () => {
    for (const [index, offering] of SPRING_OFFERINGS.entries()) {
      await new Offering({
        course: oid(),
        term: oid(),
        instructors: ['Demo Instructor'],
        eligibleGroups: [
          { major: 'CS', semester: 5 },
          { major: 'CS', semester: 6 },
        ],
        isPublished: offering.isPublished,
        slots: demoSlots(index),
      }).validate();
    }
  });

  it('has the seven students with unique IDs and e-mails, all CS advising students', async () => {
    expect(DEMO_STUDENTS.map((s) => s.studentId)).toEqual([
      '64-14001',
      '64-14002',
      '64-14003',
      '64-14004',
      '64-14005',
      '64-14006',
      '64-14007',
    ]);
    const emails = DEMO_STUDENTS.map((s) => s.email);
    expect(new Set(emails).size).toBe(emails.length);
    for (const s of DEMO_STUDENTS) {
      expect(s.studentId).toMatch(STUDENT_ID_REGEX);
      expect(s.email).toBe(`${s.fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`);
      expect([5, 6]).toContain(s.currentSemester);
      await new Student({
        user: oid(),
        studentId: s.studentId,
        major: 'CS',
        currentSemester: s.currentSemester,
        gpa: 2.5,
      }).validate();
    }
  });

  it('every record row is a valid AcademicRecord with no repeated unique key', async () => {
    for (const s of DEMO_STUDENTS) {
      const rows = recordRows(s);
      const keys = rows.map((r) => [r.courseCode, r.academicYear, r.season, r.sitting].join('|'));
      expect(new Set(keys).size).toBe(keys.length);
      for (const row of rows) {
        await new AcademicRecord({ ...row, student: oid(), course: oid() }).validate();
        expect(['2024/2025', '2025/2026', '2026/2027']).toContain(row.academicYear);
        if (row.status === 'failed')
          expect(row).toMatchObject({ grade: 'F', gradePoint: 5, sitting: 'regular' });
        if (row.status === 'current')
          expect(row).toMatchObject({ academicYear: '2026/2027', season: 'Winter' });
      }
    }
  });

  it('64-14007 has the records of every case; the others have none for group G', () => {
    const seven = DEMO_STUDENTS.find((s) => s.studentId === '64-14007');
    expect(recordRows(seven).map((r) => `${r.courseCode}:${r.status}`)).toEqual([
      'CSEN 927:passed',
      'CSEN 951:passed',
      'CSEN 953:current',
      'CSEN 954:failed',
      'CSEN 955:unattended',
    ]);
    for (const s of DEMO_STUDENTS.filter((d) => d !== seven)) {
      expect(recordRows(s).filter((r) => /^CSEN 95/.test(r.courseCode))).toEqual([]);
    }
  });
});
