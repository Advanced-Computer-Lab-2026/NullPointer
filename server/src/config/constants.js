// Shared enums and rules. Add new shared constants here (not inside individual files) so everyone uses the same values.

export const ROLES = Object.freeze({
  NORMAL_STUDENT: 'normal_student',
  ADVISING_STUDENT: 'advising_student',
  ADVISOR: 'advisor',
  COORDINATOR: 'coordinator',
  ADMINISTRATOR: 'administrator',
});
export const ROLE_VALUES = Object.values(ROLES);
export const STUDENT_ROLES = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];

export const TERM_SEASONS = ['Winter', 'Spring', 'Summer'];
export const ACADEMIC_YEAR_REGEX = /^\d{4}\/\d{4}$/;

export const STAFF_EMAIL_DOMAIN = '@guc.edu.eg';
export const STUDENT_EMAIL_DOMAIN = '@student.guc.edu.eg';

// The workbook says XX-XXXX but its own example is 64-12345, so 4 or 5 digits are accepted. Tighten once decided.
export const STUDENT_ID_REGEX = /^\d{2}-\d{4,5}$/;

export const MAJORS = ['CS', 'DMET'];
export const ACADEMIC_STANDINGS = ['Good Academic Standing', 'Probation'];
export const ADVISING_REASONS = [
  'Probation',
  'More than two failed courses in a season',
  'Unattended courses',
  'Undeclared major',
  'Transfer',
];

export const COURSE_TYPES = ['core', 'elective', 'huma'];
export const MAJORSCODE = ['CSEN', 'DMET'];
export const SEASONS = ['Winter', 'Spring', 'Summer']; 
export const COURSE_CODE_REGEX = /^[A-Za-z]+ \d{2,4}$/; // "CSEN 102", "CHEMp 102"
// REQ-005: kinds of in-app notification. Add a value here when your feature sends a new kind.
export const NOTIFICATION_TYPES = ['general', 'account', 'advising', 'schedule'];
