// Mirror of the server enums the UI needs (server/src/config/constants.js is the source of truth).
export const ROLES = {
  NORMAL_STUDENT: 'normal_student',
  ADVISING_STUDENT: 'advising_student',
  ADVISOR: 'advisor',
  COORDINATOR: 'coordinator',
  ADMINISTRATOR: 'administrator',
};

// Names shown to users.
export const ROLE_LABELS = {
  normal_student: 'Student',
  advising_student: 'Advising student',
  advisor: 'Advisor',
  coordinator: 'Coordinator',
  administrator: 'Administrator',
};

// Keep season choices aligned with server/src/config/constants.js.
export const TERM_SEASONS = ['Winter', 'Spring', 'Summer'];
