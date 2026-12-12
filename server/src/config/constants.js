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
export const ACADEMIC_STANDING = Object.freeze({ GOOD: 'Good Academic Standing', PROBATION: 'Probation' });
export const ACADEMIC_STANDINGS = Object.values(ACADEMIC_STANDING);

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
// The university's time zone (IANA name). Timetable "HH:mm" times are local times in this zone (REQ-116 calendar sync).
export const UNIVERSITY_TIMEZONE = 'Africa/Cairo';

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
export const NOTIFICATION_TYPES = ['general', 'account', 'advising', 'schedule', 'swap', 'request', 'payment', 'graduation'];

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

// ---------------------------------------------------------------------------------------------------------------
// Sprint 2 shared constants (docs/schema.md, "Sprint 2 design"). Khalid owns this block: other people do not edit it,
// they ask. Every status is stored exactly as written here.
// ---------------------------------------------------------------------------------------------------------------

// REQ-035 to 039: a normal student's whole-schedule swap request.
export const SWAP_REQUEST_STATUS = Object.freeze({
  OPEN: 'open',
  COMPLETED: 'completed',
  WITHDRAWN: 'withdrawn',
  EXPIRED: 'expired',
});
export const SWAP_REQUEST_STATUS_VALUES = Object.values(SWAP_REQUEST_STATUS);

// REQ-040 to 048: an advising student's request to change one slot.
export const SLOT_CHANGE_STATUS = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
});
export const SLOT_CHANGE_STATUS_VALUES = Object.values(SLOT_CHANGE_STATUS);

// REQ-064 to 069: an advisor's request to remove a mandatory course.
export const MANDATORY_REMOVAL_STATUS = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
});
export const MANDATORY_REMOVAL_STATUS_VALUES = Object.values(MANDATORY_REMOVAL_STATUS);
export const MANDATORY_REMOVAL_REASONS = Object.freeze({
  MAKEUP_ELIGIBILITY: 'makeup_eligibility',
  DEFERRAL_OVER_157_HOURS: 'deferral_over_157_hours',
  RESTRICTED_COURSE_PAIR: 'restricted_course_pair',
});
export const MANDATORY_REMOVAL_REASON_VALUES = Object.values(MANDATORY_REMOVAL_REASONS);
// REQ-064: a mandatory course can be deferred when the student completed more than this many hours.
export const MANDATORY_REMOVAL_DEFERRAL_HOURS = 157;

// REQ-083 to 087, 096: the coordinator's decision on an extra-hours request.
export const EXTRA_HOURS_DECISION = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
});
export const EXTRA_HOURS_DECISION_VALUES = Object.values(EXTRA_HOURS_DECISION);

// REQ-090 to 095, 102: the student's settlement of an approved extra-hours request.
export const SETTLEMENT_STATUS = Object.freeze({
  AWAITING_PAYMENT_CHOICE: 'awaiting_payment_choice',
  PAID: 'paid',
  DEFERRED_TO_NEXT_INSTALLMENT: 'deferred_to_next_installment',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
});
export const SETTLEMENT_STATUS_VALUES = Object.values(SETTLEMENT_STATUS);
export const SETTLEMENT_OPTIONS = Object.freeze({ PAY_NOW: 'pay_now', NEXT_INSTALLMENT: 'next_installment' });
export const SETTLEMENT_OPTION_VALUES = Object.values(SETTLEMENT_OPTIONS);
export const PAYMENT_METHODS = Object.freeze({ WALLET: 'wallet', GATEWAY: 'gateway' });
export const PAYMENT_METHOD_VALUES = Object.values(PAYMENT_METHODS);

// REQ-091 to 102, 127: one payment, deferred charge or reversal.
export const FINANCIAL_RECORD_STATUS = Object.freeze({
  PAID: 'paid',
  DEFERRED: 'deferred',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
});
export const FINANCIAL_RECORD_STATUS_VALUES = Object.values(FINANCIAL_RECORD_STATUS);

// REQ-102: an advising student's request to cancel a paid or deferred extra-hours request (refund or cancelled charge).
export const CANCELLATION_REQUEST_STATUS = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
});
export const CANCELLATION_REQUEST_STATUS_VALUES = Object.values(CANCELLATION_REQUEST_STATUS);

// REQ-103 to 114: graduation plans and exit exams.
export const GRADUATION_PLAN_STATUS = Object.freeze({ DRAFT: 'draft', SUBMITTED: 'submitted', ACCEPTED: 'accepted' });
export const GRADUATION_PLAN_STATUS_VALUES = Object.values(GRADUATION_PLAN_STATUS);
export const EXIT_EXAM_STATUS = Object.freeze({ PENDING: 'pending', APPROVED: 'approved', REJECTED: 'rejected' });
export const EXIT_EXAM_STATUS_VALUES = Object.values(EXIT_EXAM_STATUS);

// REQ-081, 082, 123 to 126: the log of processing and reopening an advising schedule.
export const SCHEDULE_ACTIVITY_ACTIONS = Object.freeze({ PROCESSED: 'processed', REOPENED: 'reopened' });
export const SCHEDULE_ACTIVITY_ACTION_VALUES = Object.values(SCHEDULE_ACTIVITY_ACTIONS);

// REQ-116: supported calendar providers.
export const CALENDAR_PROVIDERS = Object.freeze({ GOOGLE: 'google', OUTLOOK: 'outlook' });
export const CALENDAR_PROVIDER_VALUES = Object.values(CALENDAR_PROVIDERS);

// REQ-118, 121: what a ReminderLog row remembers.
export const REMINDER_KINDS = Object.freeze({ ADVISING_DEADLINE: 'advising_deadline', PROBATION_WARNING: 'probation_warning' });
export const REMINDER_KIND_VALUES = Object.values(REMINDER_KINDS);

// REQ-118: the probation warning email. A student's `probationStreak` counts the semesters in a row they ended on
// probation; the email goes out when it reaches `afterSemesters`. Only Winter and Spring are semesters (Summer is not).
export const PROBATION_WARNING = Object.freeze({
  afterSemesters: 2,
  semesterSeasons: Object.freeze(['Winter', 'Spring']),
});

// The product name, for texts the server writes (emails). The client has its own copy in src/ui/brand.js.
export const APP_NAME = 'Wovn';

// REQ-083: price of extra credit hours, in whole EGP per hour.
export const EXTRA_HOURS_RATES = Object.freeze({ REPEATED_COURSE_PER_HOUR: 1000, NEW_COURSE_PER_HOUR: 800 });

// REQ-059, 063, 073, 079, 083: credit-hour limits. The one calculation that uses them is allowedCreditHours(student)
// (REQ-059). Semesters below 3 are not given in the workbook table: the REQ-059 owner decides them with the PM.
export const CREDIT_HOUR_LIMITS = Object.freeze({
  allowanceBySemester: Object.freeze([
    Object.freeze({ fromSemester: 3, toSemester: 4, hours: 34 }),
    Object.freeze({ fromSemester: 5, toSemester: 6, hours: 30 }),
    Object.freeze({ fromSemester: 7, toSemester: 7, hours: 28 }),
    Object.freeze({ fromSemester: 8, toSemester: null, hours: 24 }), // 8 and later
  ]),
  maximumHours: 34,
  // A student on probation (GPA 3.70 or above in this workbook's convention) gets 25% fewer hours, rounded up.
  probation: Object.freeze({ gpaThreshold: 3.7, reductionPercent: 25 }),
  // A student who will not graduate within a year may take at most this many hours above the allowance.
  extraHoursMaxNotGraduatingWithinYear: 3,
});

// Advisor office hours and booking: an Advisor publishes one-time dated times for the coming week ("YYYY-MM-DD",
// "HH:mm" Cairo times, Saturday to Thursday) and an advising student books a meeting with their own advisor inside them.
// There is no check against the student's classes.
export const ADVISOR_MEETING_STATUS = Object.freeze({
  BOOKED: 'booked',
  CANCELLED: 'cancelled',
  ATTENDED: 'attended',
  NO_SHOW: 'no_show',
});
export const ADVISOR_MEETING_STATUS_VALUES = Object.values(ADVISOR_MEETING_STATUS);
export const ADVISOR_MEETING_RULES = Object.freeze({
  slotMinutes: 15, // every meeting is 15 minutes; availability windows start and end on a quarter hour
  changeCutoffHours: 2, // a student can cancel or reschedule until 2 hours before the meeting starts
  bookingWindowDays: 7, // a student sees and books times from today to 6 days ahead
  maxUpcomingPerStudent: 1, // a student holds at most one booked meeting that has not started yet
  reminderHoursBefore: 24, // the reminder email goes out about 24 hours before the meeting
  maxWindowsPerAdvisor: 30,
  noteMaxLength: 500,
});

// ---------------------------------------------------------------------------------------------------------------
// Sprint 3: Smart Swap Marketplace (normal students). A ranked marketplace entry per student and term, and the
// matches the system finds between entries (a direct swap or a three-student cycle, the "double switch").
// ---------------------------------------------------------------------------------------------------------------
export const SWAP_ENTRY_STATUS = Object.freeze({
  SEARCHING: 'searching',
  ON_HOLD: 'on_hold', // part of a pending match: cannot be edited or join another match
  COMPLETED: 'completed',
  WITHDRAWN: 'withdrawn',
  EXPIRED: 'expired',
});
export const SWAP_ENTRY_STATUS_VALUES = Object.values(SWAP_ENTRY_STATUS);
// Entry statuses that still count as the student's one active entry.
export const SWAP_ENTRY_ACTIVE_STATUSES = Object.freeze([SWAP_ENTRY_STATUS.SEARCHING, SWAP_ENTRY_STATUS.ON_HOLD]);

// What happened to an entry, kept in SwapEntry.history (append-only).
export const SWAP_ENTRY_EVENTS = Object.freeze({
  JOINED: 'joined',
  EDITED: 'edited',
  MATCHED: 'matched',
  CONFIRMED: 'confirmed',
  DECLINED: 'declined',
  RELEASED: 'released', // the match was cancelled or expired and the entry went back to searching
  COMPLETED: 'completed',
  WITHDRAWN: 'withdrawn',
  EXPIRED: 'expired',
});
export const SWAP_ENTRY_EVENT_VALUES = Object.values(SWAP_ENTRY_EVENTS);

export const SWAP_MATCH_STATUS = Object.freeze({
  PENDING: 'pending',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
});
export const SWAP_MATCH_STATUS_VALUES = Object.values(SWAP_MATCH_STATUS);

export const SWAP_MATCH_TYPES = Object.freeze({ DIRECT: 'direct', CYCLE3: 'cycle3' });
export const SWAP_MATCH_TYPE_VALUES = Object.values(SWAP_MATCH_TYPES);

export const SWAP_MARKET = Object.freeze({
  MAX_PREFERENCES: 3, // a student ranks 1 to 3 groups
  CONFIRM_HOURS: 24, // a match waits this long for confirmations (never past the term's swap deadline)
  SWEEP_MINUTES: 15, // how often the background sweep expires matches and runs matching again
});
