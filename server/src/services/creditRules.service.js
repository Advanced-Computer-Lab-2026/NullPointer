import { CREDIT_HOUR_LIMITS } from '../config/constants.js';

const { allowanceBySemester, probation } = CREDIT_HOUR_LIMITS;

// Standard allowance for a semester, before any probation reduction.
// null when the workbook gives none (semesters 1 and 2).
export const standardHourAllowance = (semester) => {
  const allowance = allowanceBySemester.find(
    (item) =>
      semester >= item.fromSemester && (item.toSemester == null || semester <= item.toSemester),
  );
  return allowance ? allowance.hours : null;
};

// Probation is GPA 3.70 or above on the GUC scale (REQ-059).
export const isOnProbation = (student) =>
  typeof student?.gpa === 'number' && student.gpa >= probation.gpaThreshold;

// REQ-059: the credit hours a student may take (null when the semester has no defined allowance).
export const allowedCreditHours = (student) => {
  const allowance = standardHourAllowance(student?.currentSemester);
  if (allowance === null) return null;
  if (!isOnProbation(student)) return allowance;

  // 25% fewer hours, rounded up: 34 -> 25.5 -> 26
  return Math.ceil((allowance * (100 - probation.reductionPercent)) / 100);
};

export const getCreditHourAllowance = (student) => ({
  hours: allowedCreditHours(student),
  standardHours: standardHourAllowance(student?.currentSemester),
  onProbation: isOnProbation(student),
  canReceiveIncrease: !isOnProbation(student),
});