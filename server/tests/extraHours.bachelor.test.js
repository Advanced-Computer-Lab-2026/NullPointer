import { describe, it, expect } from 'vitest';
import { checkEligibility } from '../src/services/extraHours.service.js';

// REQ-060: bachelor-project mode of the hours rules. Semester 5 has an allowance of 30; GPA 2.5 is not probation.
const student = { currentSemester: 5, gpa: 2.5, academicStanding: 'Good Academic Standing' };
const picture = (scheduledHours = 0, otherExtraHours = 0) => ({ scheduledHours, otherExtraHours });
const fits = (r) => r.problems.some((p) => /fit within the student's allowance/.test(p));

describe('checkEligibility in bachelor-project mode (REQ-060)', () => {
  it('still refuses a normal request whose courses fit within the allowance', () => {
    expect(fits(checkEligibility(student, picture(0), 6, { onRequest: true }))).toBe(true);
  });

  it('accepts the same courses in bachelor-project mode', () => {
    const result = checkEligibility(student, picture(0), 6, {
      onRequest: true,
      bachelorProject: true,
      projectHours: 20,
    });
    expect(fits(result)).toBe(false);
    expect(result.problems).toEqual([]);
    expect(result.eligibility.projectedHours).toBe(26);
  });

  it('counts the project hours towards the 34-hour maximum', () => {
    const result = checkEligibility(student, picture(12), 6, {
      onRequest: true,
      bachelorProject: true,
      projectHours: 20,
    });
    expect(result.eligibility.projectedHours).toBe(38);
    expect(result.problems.some((p) => /absolute maximum is 34/.test(p))).toBe(true);
  });

  it('ignores projectHours outside bachelor-project mode', () => {
    const result = checkEligibility(student, picture(12), 6, { onRequest: true, projectHours: 20 });
    expect(result.eligibility.projectedHours).toBe(18);
  });

  it('still refuses a probation student in bachelor-project mode', () => {
    const result = checkEligibility({ ...student, gpa: 3.8 }, picture(0), 6, {
      onRequest: true,
      bachelorProject: true,
      projectHours: 20,
    });
    expect(result.problems.some((p) => /probation/.test(p))).toBe(true);
  });
});