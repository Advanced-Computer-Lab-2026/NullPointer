import { describe, it, expect } from 'vitest';
import {
  ENGLISH_COURSE_CODES,
  evaluateBachelorProject,
} from '../src/services/bachelorProject.service.js';
import {
  allowedCreditHours,
  getCreditHourAllowance,
  isOnProbation,
} from '../src/services/creditRules.service.js';

// REQ-059: bachelor-project eligibility. The rule is a pure function, so no database is needed.
const REQUIRED = ['CSEN 101', 'CSEN 102', 'MATH 201', 'PHYS 101'];
const passedAll = (codes) => codes.map((courseCode) => ({ courseCode, status: 'passed' }));
const english = () => passedAll(ENGLISH_COURSE_CODES);
const evaluate = (records, requiredCodes = [...REQUIRED, ...ENGLISH_COURSE_CODES]) =>
  evaluateBachelorProject({ requiredCodes, records });

describe('evaluateBachelorProject (REQ-059)', () => {
  it('is eligible when semesters 1-6 and all English courses are passed', () => {
    const result = evaluate([...passedAll(REQUIRED), ...english()]);
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it.each([1, 2])('stays eligible with %i failed courses when English is complete', (count) => {
    const failed = REQUIRED.slice(0, count).map((courseCode) => ({ courseCode, status: 'failed' }));
    const result = evaluate([...failed, ...passedAll(REQUIRED.slice(count)), ...english()]);
    expect(result.eligible).toBe(true);
    expect(result.failedCourses).toHaveLength(count);
  });

  it('is not eligible with three failed courses', () => {
    const failed = REQUIRED.slice(0, 3).map((courseCode) => ({ courseCode, status: 'failed' }));
    const result = evaluate([...failed, ...passedAll(REQUIRED.slice(3)), ...english()]);
    expect(result.eligible).toBe(false);
    expect(result.failedCourses).toHaveLength(3);
    expect(result.reasons[0]).toMatch(/3 failed courses/);
  });

  it('is not eligible when a course was never taken or is unattended', () => {
    const result = evaluate([...passedAll(REQUIRED.slice(1)), ...english()]);
    expect(result.eligible).toBe(false);
    expect(result.incompleteCourses).toEqual([REQUIRED[0]]);
  });

  it.each(ENGLISH_COURSE_CODES)('is not eligible when %s is not passed', (missing) => {
    const records = [...passedAll(REQUIRED), ...passedAll(ENGLISH_COURSE_CODES.filter((c) => c !== missing))];
    const result = evaluate(records);
    expect(result.eligible).toBe(false);
    expect(result.missingEnglishCourses).toEqual([missing]);
  });

  it('is not eligible when an English course is failed, even with only one failure overall', () => {
    const records = [
      ...passedAll(REQUIRED),
      ...passedAll(ENGLISH_COURSE_CODES.filter((c) => c !== 'RPW 401')),
      { courseCode: 'RPW 401', status: 'failed' },
    ];
    const result = evaluate(records);
    expect(result.eligible).toBe(false);
    expect(result.missingEnglishCourses).toEqual(['RPW 401']);
  });

  it('does not count an English course twice (English list and semesters 1-6 list)', () => {
    const records = [...passedAll(REQUIRED), ...passedAll(ENGLISH_COURSE_CODES.filter((c) => c !== 'AS 102')), { courseCode: 'AS 102', status: 'failed' }];
    const result = evaluate(records);
    expect(result.failedCourses).toEqual([]);
    expect(result.missingEnglishCourses).toEqual(['AS 102']);
  });

  it('counts a course failed first and passed in a makeup as passed', () => {
    const records = [
      { courseCode: 'CSEN 101', status: 'failed' },
      { courseCode: 'CSEN 101', status: 'passed' },
      ...passedAll(REQUIRED.slice(1)),
      ...english(),
    ];
    const result = evaluate(records);
    expect(result.eligible).toBe(true);
    expect(result.failedCourses).toEqual([]);
  });

  it('matches course codes without regard to case or spaces around them', () => {
    const result = evaluate([...passedAll(REQUIRED.map((c) => ` ${c.toLowerCase()} `)), ...english()]);
    expect(result.eligible).toBe(true);
  });

  it('lists every reason when several rules are broken', () => {
    const result = evaluate([]);
    expect(result.eligible).toBe(false);
    expect(result.reasons).toHaveLength(2); // English not passed, courses not completed
  });
});

// REQ-059: the allowance table and the probation rule.
describe('credit-hour allowance (REQ-059)', () => {
  const at = (currentSemester, gpa = 2) => ({ currentSemester, gpa });

  it.each([
    [3, 34],
    [4, 34],
    [5, 30],
    [6, 30],
    [7, 28],
    [8, 24],
    [11, 24],
  ])('gives semester %i a standard allowance of %i hours', (semester, hours) => {
    expect(allowedCreditHours(at(semester))).toBe(hours);
  });

  it.each([1, 2])('gives semester %i no allowance', (semester) => {
    expect(allowedCreditHours(at(semester))).toBeNull();
  });

  it('treats GPA 3.70 as probation and 3.69 as not', () => {
    expect(isOnProbation({ gpa: 3.7 })).toBe(true);
    expect(isOnProbation({ gpa: 3.69 })).toBe(false);
    expect(isOnProbation({})).toBe(false);
  });

  it.each([
    [3, 26], // 34 -> 25.5 -> 26
    [5, 23], // 30 -> 22.5 -> 23
    [7, 21], // 28 -> 21
    [8, 18], // 24 -> 18
  ])('cuts a probation student in semester %i to %i hours (25%%, rounded up)', (semester, hours) => {
    expect(allowedCreditHours(at(semester, 3.7))).toBe(hours);
  });

  it('says a probation student cannot receive an increase', () => {
    expect(getCreditHourAllowance(at(4, 3.9))).toEqual({
      hours: 26,
      standardHours: 34,
      onProbation: true,
      canReceiveIncrease: false,
    });
    expect(getCreditHourAllowance(at(4, 2)).canReceiveIncrease).toBe(true);
  });
});
