import { CREDIT_HOUR_LIMITS } from '../config/constants.js';

// TEMP copy of REQ-059 (Abdulrahman Mohamed): how many credit hours a student may take in one term.
// When creditRules.service.js is in dev, change the one import in graduationPlan.service.js to './creditRules.service.js'
// and delete this file. The numbers live in CREDIT_HOUR_LIMITS (config/constants.js); nothing is repeated here.
//
// Returns the allowance for `student.currentSemester`, or null when the workbook gives no number for that semester
// (semesters 1 and 2). The caller decides what to do with null.
export function allowedCreditHours(student) {
  const band = CREDIT_HOUR_LIMITS.allowanceBySemester.find(
    ({ fromSemester, toSemester }) =>
      student.currentSemester >= fromSemester &&
      (toSemester === null || student.currentSemester <= toSemester),
  );
  if (!band) return null;

  // A student on probation gets 25% fewer hours, rounded up (CREDIT_HOUR_LIMITS.probation).
  const { gpaThreshold, reductionPercent } = CREDIT_HOUR_LIMITS.probation;
  const onProbation = typeof student.gpa === 'number' && student.gpa >= gpaThreshold;
  if (!onProbation) return band.hours;

  return Math.ceil((band.hours * (100 - reductionPercent)) / 100);
}
