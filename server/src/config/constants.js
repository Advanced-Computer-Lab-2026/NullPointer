// Shared enums and rules. Add new shared constants here instead of inside individual files.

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
export const SEASONS = TERM_SEASONS;
export const COURSE_TYPES = ['core', 'elective', 'huma'];
// Catalogue major codes follow the curriculum sheet; student majors retain their existing values.
export const MAJORSCODE = ['CSEN', 'DMET'];
export const COURSE_CODE_REGEX = /^[A-Za-z]+ \d{3,4}$/; // Catalogue codes include CHEMp 102.
export const ACADEMIC_YEAR_REGEX = /^\d{4}\/\d{4}$/;

export const SLOT_TYPES = Object.freeze({
  LECTURE: 'lecture',
  TUTORIAL: 'tutorial',
  LAB: 'lab',
});
export const SLOT_TYPE_VALUES = Object.values(SLOT_TYPES);
export const SLOT_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const SLOT_TIME_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const STAFF_EMAIL_DOMAIN = '@guc.edu.eg';
export const STUDENT_EMAIL_DOMAIN = '@student.guc.edu.eg';

// The workbook says XX-XXXX but gives 64-12345, so 4 or 5 digits are accepted. Tighten once decided.
export const STUDENT_ID_REGEX = /^\d{2}-\d{4,5}$/;

export const MAJORS = ['CS', 'DMET'];
export const ACADEMIC_STANDINGS = ['Good Academic Standing', 'Probation'];

// REQ-030: a student's schedule for one term (Schedule model).
// Workbook REQ-030: a schedule created from the group's published template is a "processed" schedule.
export const SCHEDULE_STATUSES = Object.freeze({ PROCESSED: 'processed' });
export const SCHEDULE_STATUS_VALUES = Object.values(SCHEDULE_STATUSES);
// REQ-006: normal-student workflow statuses (Student.workflowStatus), set by services only.
export const NORMAL_WORKFLOW_STATUSES = Object.freeze({
  SCHEDULE_ASSIGNED: 'Schedule Assigned',
  SWAP_REQUEST_OPEN: 'Swap Request Open',
  SWAP_COMPLETED: 'Swap Completed',
  SWAP_WITHDRAWN: 'Swap Withdrawn',
  SWAP_EXPIRED: 'Swap Expired',
});
export const NORMAL_WORKFLOW_STATUS_VALUES = Object.values(NORMAL_WORKFLOW_STATUSES);
// REQ-006: advising-student workflow statuses (Student.workflowStatus), set by services only.
export const ADVISING_WORKFLOW_STATUSES = Object.freeze({
  NOT_STARTED: 'Not Started',
  DRAFT: 'Draft',
  READY_FOR_STUDENT_REVIEW: 'Ready for Student Review',
  CHANGE_REQUEST_PENDING: 'Change Request Pending',
  PENDING_APPROVAL: 'Pending Approval',
  AWAITING_PAYMENT_CHOICE: 'Awaiting Payment Choice',
  DEFERRED_TO_NEXT_INSTALLMENT: 'Deferred to Next Installment',
  READY_TO_PROCESS: 'Ready to Process',
  PROCESSED: 'Processed',
  REOPENED: 'Reopened',
});
export const ADVISING_WORKFLOW_STATUS_VALUES = Object.values(ADVISING_WORKFLOW_STATUSES);
export const WORKFLOW_STATUS_VALUES = [
  ...NORMAL_WORKFLOW_STATUS_VALUES,
  ...ADVISING_WORKFLOW_STATUS_VALUES,
];
// REQ-008: account status filter of the students list (maps to User.isActive).
export const ACCOUNT_STATUSES = Object.freeze({ ACTIVE: 'active', INACTIVE: 'inactive' });
export const ACCOUNT_STATUS_VALUES = Object.values(ACCOUNT_STATUSES);
// REQ-006/REQ-008: what a student's workflow is waiting on
export const BLOCKING_STEPS = Object.freeze([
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
]);
export const BLOCKING_STEP_NONE = 'none';
// REQ-052: the blocking steps an advising student can have ('Swap request awaiting review' only applies to normal students).
export const ADVISING_BLOCKING_STEPS = Object.freeze(
  BLOCKING_STEPS.filter((step) => step !== 'Swap request awaiting review'),
);
export const ADVISING_REASONS = [
  'Probation',
  'More than two failed courses in a season',
  'Unattended courses',
  'Undeclared major',
  'Transfer',
];

// Teaching week (Friday is the weekend) and the "HH:mm" time format: the same values as the offering
// slots above (REQ-022), under the names the schedule and preference code uses.
export const WEEK_DAYS = SLOT_DAYS;
export const TIME_REGEX = SLOT_TIME_REGEX;

// REQ-057: kinds of scheduling preference an advising student can rank.
export const PREFERENCE_TYPES = Object.freeze({
  PREFERRED_DAY: 'preferredDay',
  AVOIDED_DAY: 'avoidedDay',
  DESIRED_DAY_OFF: 'desiredDayOff',
  PREFERRED_TIME_RANGE: 'preferredTimeRange',
  AVOIDED_TIME_RANGE: 'avoidedTimeRange',
  PREFERRED_GROUP: 'preferredGroup',
});
export const PREFERENCE_TYPE_VALUES = Object.values(PREFERENCE_TYPES);
export const MAX_PREFERENCES = 20;
export const PREFERENCE_NOTE_MAX = 500;

// REQ-062/074/080/081/082: advising schedules (AdvisingSchedule model). An Advisor or Coordinator creates and
// saves a draft (062/074), marks it ready for the student's review (080) and processes it (081).
// Reopening a processed schedule returns it to draft (082). The student sees it from ready_for_review on.
export const ADVISING_SCHEDULE_STATUS = Object.freeze({
  DRAFT: 'draft',
  READY_FOR_REVIEW: 'ready_for_review',
  PROCESSED: 'processed',
});
export const ADVISING_SCHEDULE_STATUS_VALUES = Object.values(ADVISING_SCHEDULE_STATUS);

// REQ-005: kinds of in-app notification. Add a value here when your feature sends a new kind.
export const NOTIFICATION_TYPES = ['general', 'account', 'advising', 'schedule'];

// REQ-028: standard schedule templates for normal students.
export const TEMPLATE_STATUSES = Object.freeze({ DRAFT: 'draft', PUBLISHED: 'published' });
export const TEMPLATE_STATUS_VALUES = Object.values(TEMPLATE_STATUSES);
// Workbook curriculum note: 2 hours = 1 lecture, tutorial or lab.
export const HOURS_PER_SESSION = 2;
// An odd hour is covered by a session held every other week, in week A or week B.
export const ALTERNATING_WEEKS = ['A', 'B'];

export const WALLET_TRANSACTION_TYPES = Object.freeze({
  CREDIT: 'credit',
  DEBIT: 'debit',
});
export const WALLET_TRANSACTION_TYPE_VALUES = Object.values(WALLET_TRANSACTION_TYPES);
// REQ-054/055/056: academic records
export const RECORD_STATUSES = ['passed', 'failed', 'current', 'unattended'];
export const SITTINGS = ['regular', 'first_makeup', 'second_makeup'];
// Student.major uses CS; the course catalogue uses CSEN.
export const MAJOR_TO_CATALOGUE = Object.freeze({ CS: 'CSEN', DMET: 'DMET' });
