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

export const MAJORS = ['CS', 'DMET'];
export const SLOT_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const SLOT_TYPES = ['lecture', 'tutorial', 'lab'];
export const SLOT_TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' };

export const TEMPLATE_STATUS_LABELS = { draft: 'Draft', published: 'Published' };
