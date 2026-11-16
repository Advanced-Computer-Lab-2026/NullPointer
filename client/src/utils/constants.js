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

// REQ-103 to 114: graduation plan statuses (copied from GRADUATION_PLAN_STATUS in server/src/config/constants.js).
export const GRADUATION_PLAN_STATUS = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  ACCEPTED: 'accepted',
};

// REQ-006 to REQ-008: students list filters (copied from server/src/config/constants.js).
export const ACADEMIC_STANDINGS = ['Good Academic Standing', 'Probation'];
export const WORKFLOW_STATUSES = [
  'Schedule Assigned',
  'Swap Request Open',
  'Swap Completed',
  'Swap Withdrawn',
  'Swap Expired',
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened',
];
export const ACCOUNT_STATUSES = { ACTIVE: 'active', INACTIVE: 'inactive' };
// REQ-006/REQ-008: what a student's workflow is waiting on ('none' = no blocking step).
export const BLOCKING_STEPS = [
  'Swap request awaiting review',
  'Advisor to create the draft',
  'Advisor to complete the draft',
  'Student review or slot-change request',
  'Slot-change request decision',
  'Approval pending',
  'Student payment choice',
  'Awaiting settlement (next installment)',
  'Advisor to process the schedule',
  'Advisor to update the reopened schedule',
];
export const BLOCKING_STEP_NONE = 'none';
// REQ-052: the blocking steps an advising student can have (BLOCKING_STEPS without
// 'Swap request awaiting review', which only applies to normal students).
// The server holds the master copy: keep in sync with ADVISING_BLOCKING_STEPS in server/src/config/constants.js.
export const ADVISING_BLOCKING_STEPS = [
  'Advisor to create the draft',
  'Advisor to complete the draft',
  'Student review or slot-change request',
  'Slot-change request decision',
  'Approval pending',
  'Student payment choice',
  'Awaiting settlement (next installment)',
  'Advisor to process the schedule',
  'Advisor to update the reopened schedule',
];
// REQ-052: advising reasons and the workflow statuses of an advising schedule (advising students filters).
// The server holds the master copies: keep in sync with ADVISING_REASONS and ADVISING_WORKFLOW_STATUS_VALUES in
// server/src/config/constants.js.
export const ADVISING_REASONS = [
  'Probation',
  'More than two failed courses in a season',
  'Unattended courses',
  'Undeclared major',
  'Transfer',
];
export const ADVISING_WORKFLOW_STATUSES = [
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened',
];
export const SLOT_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const SLOT_TYPES = ['lecture', 'tutorial', 'lab'];
export const SLOT_TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' };

// Slot-change requests (REQ-040 to 042). Keep aligned with server/src/config/constants.js.
export const SLOT_CHANGE_STATUS = { PENDING: 'pending' };

// Exit-exam requests (REQ-108, 109, 115). Keep aligned with EXIT_EXAM_STATUS in server/src/config/constants.js.
export const EXIT_EXAM_STATUS = Object.freeze({ PENDING: 'pending', APPROVED: 'approved', REJECTED: 'rejected' });
export const EXIT_EXAM_STATUS_OPTIONS = [
  { value: EXIT_EXAM_STATUS.PENDING, label: 'Pending' },
  { value: EXIT_EXAM_STATUS.APPROVED, label: 'Approved' },
  { value: EXIT_EXAM_STATUS.REJECTED, label: 'Rejected' },
];
export const PREFERENCE_NOTE_MAX = 500;

export const TEMPLATE_STATUS_LABELS = { draft: 'Draft', published: 'Published' };

// Keep season choices aligned with server/src/config/constants.js.
export const TERM_SEASONS = ['Winter', 'Spring', 'Summer'];
// REQ-118: only Winter and Spring are semesters for the probation counter (same as PROBATION_WARNING on the server).
export const PROBATION_SEMESTER_SEASONS = ['Winter', 'Spring'];

// Course catalogue (REQ-18 to REQ-20). The server is the authority, these only drive the form controls.
export const COURSE_TYPES = ['core', 'elective', 'huma'];
export const MAJOR_CODES = ['CSEN', 'DMET'];
export const SEASONS = ['Winter', 'Spring', 'Summer'];
export const COURSE_CODE_REGEX = /^[A-Za-z]+ \d{3,4}$/; // "CSEN 102", "CHEMp 102"
export const SITTING_LABELS = {
  regular: 'Regular',
  first_makeup: 'First makeup',
  second_makeup: 'Second makeup',
};
