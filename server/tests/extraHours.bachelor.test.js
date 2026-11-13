import { describe, it, expect } from 'vitest';
import { checkEligibility } from '../src/services/extraHours.service.js';

// REQ-060: bachelor-project mode of the hours rules. A bachelor student is in semester 8 (allowance 24, graduating
// within one year by the provisional rule); GPA 2.5 is not probation.
const student = { currentSemester: 8, gpa: 2.5, academicStanding: 'Good Academic Standing' };
const picture = (scheduledHours = 0, otherExtraHours = 0) => ({ scheduledHours, otherExtraHours });
const fits = (r) => r.problems.some((p) => /fit within the student's allowance/.test(p));
const bachelor = { onRequest: true, bachelorProject: true, projectHours: 20 };

describe('checkEligibility in bachelor-project mode (REQ-060)', () => {
  it('still refuses a normal request whose courses fit within the allowance', () => {
    expect(fits(checkEligibility(student, picture(0), 6, { onRequest: true }))).toBe(true);
  });

  it('accepts the same courses in bachelor-project mode and counts every course hour as extra (option A)', () => {
    const result = checkEligibility(student, picture(0), 2, bachelor);
    expect(fits(result)).toBe(false);
    expect(result.problems).toEqual([]);
    expect(result.eligibility.projectedHours).toBe(22); // 20 project hours + 2: within the allowance of 24
    expect(result.eligibility.hoursAboveAllowance).toBe(2); // still all extra
  });

  it('counts the project hours towards the 34-hour maximum', () => {
    const result = checkEligibility(student, picture(12), 6, bachelor);
    expect(result.eligibility.projectedHours).toBe(38);
    expect(result.problems.some((p) => /absolute maximum is 34/.test(p))).toBe(true);
  });

  it('ignores projectHours outside bachelor-project mode', () => {
    const result = checkEligibility(student, picture(12), 6, { onRequest: true, projectHours: 20 });
    expect(result.eligibility.projectedHours).toBe(18);
  });

  it('applies the 3-hour limit to every course hour for a student not graduating within one year', () => {
    const early = { ...student, currentSemester: 6 }; // provisional rule: semester 7 or later is graduating
    const result = checkEligibility(early, picture(0), 4, bachelor);
    expect(result.eligibility.hoursAboveAllowance).toBe(4);
    expect(result.problems.some((p) => /may take at most 3/.test(p))).toBe(true);
  });

  it('still refuses a probation student in bachelor-project mode', () => {
    const result = checkEligibility({ ...student, gpa: 3.8 }, picture(0), 6, bachelor);
    expect(result.problems.some((p) => /probation/.test(p))).toBe(true);
  });
});
