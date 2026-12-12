import { ROLES } from './constants.js';

// The ONE catalogue of notification events (decision 16 in docs/schema.md). Feature owners never write titles or pick
// recipients themselves: they call notifyEvent('swap.completed', { users: [...], ... }) from services/notification.service.js.
//
// An event has:
//   type        one of NOTIFICATION_TYPES (constants.js)
//   recipients  USERS (the user ids in payload.users) or { role } (every active user with that role)
//   audience    the roles this event is meant for (REQ-117: "only events relevant to the student's type"). A named
//               user whose role is not in it is skipped, so a swap event never reaches an advising student.
//   title       (payload) => string, up to 120 characters
//   message     (payload) => string, up to 1000 characters
//   ref         optional (payload) => ({ kind, id }): what the notification is about, shown as a link later
// To add an event, add one entry here and mention it in your PR; Khalid owns this file.
export const USERS = 'users';
const COORDINATORS = Object.freeze({ role: ROLES.COORDINATOR });

// Who each group of events is for.
const NORMAL = Object.freeze([ROLES.NORMAL_STUDENT]);
const ADVISING = Object.freeze([ROLES.ADVISING_STUDENT]);
const ADVISOR = Object.freeze([ROLES.ADVISOR]);
const COORDINATOR = Object.freeze([ROLES.COORDINATOR]);
const STAFF_REMINDED = Object.freeze([ROLES.ADVISOR, ROLES.COORDINATOR]);
const STUDENTS = Object.freeze([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT]);

const text = (value, fallback = '') => (value === undefined || value === null || value === '' ? fallback : String(value));
const forCourse = (p) => (p.courseCode ? ` for ${p.courseCode}` : '');
const withNote = (p) => (p.note ? ` Note: ${p.note}` : '');
const decision = (p) => text(p.decision, 'decided');
const ref = (kind) => (p) => (p.requestId ? { kind, id: p.requestId } : undefined);

export const NOTIFICATION_EVENTS = Object.freeze({
  // ---- Students (REQ-117) ----
  'swap.requested': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapRequest'),
    title: () => 'Swap request submitted',
    message: (p) => `Your swap request${p.desiredGroups ? ` for group ${p.desiredGroups}` : ''} is open until the swap deadline.`,
  },
  'swap.completed': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapRequest'),
    title: () => 'Schedule swap completed',
    message: (p) => `Your schedule swap is complete. Your group is now ${text(p.newGroup, 'updated')}.`,
  },
  'swap.expired': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapRequest'),
    title: () => 'Swap request expired',
    message: () => 'Your swap request expired because the swap deadline passed.',
  },
  // ---- Students: Smart Swap Marketplace (Sprint 3). requestId is the SwapMatch (or SwapEntry) id ----
  'swapMarket.matchFound': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapMatch'),
    title: (p) => (p.autoAccepted ? `Match found for group ${text(p.toGroup, '')}` : `A place in group ${text(p.toGroup, '')} is available`),
    message: (p) =>
      p.autoAccepted
        ? `You will move to group ${text(p.toGroup, '')} (your choice #${text(p.rank, '1')}) as soon as the other students confirm. You chose to switch without being asked.`
        : `Group ${text(p.toGroup, '')} (your choice #${text(p.rank, '1')}) can be yours through a ${p.type === 'cycle3' ? 'three-student switch' : 'direct swap'}. Confirm by ${text(p.deadline, 'the deadline')} or the match is cancelled.`,
  },
  'swapMarket.completed': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapMatch'),
    title: (p) => `You are now in group ${text(p.newGroup, '')}`,
    message: (p) => `Your marketplace swap is complete. Your schedule is now group ${text(p.newGroup, 'updated')} (your choice #${text(p.rank, '1')}).`,
  },
  'swapMarket.cancelled': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapMatch'),
    title: () => 'Swap match cancelled',
    message: (p) => `${text(p.reason, 'The match was cancelled.')}${p.backToSearching ? ' You are back in the marketplace and we keep searching for you.' : ''}`,
  },
  'swapMarket.expired': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapMatch'),
    title: () => 'Swap match expired',
    message: (p) => `Not everyone confirmed the match in time.${p.backToSearching ? ' You are back in the marketplace and we keep searching for you.' : ''}`,
  },
  'swapMarket.entryClosed': {
    audience: NORMAL, type: 'swap', recipients: USERS, ref: ref('SwapEntry'),
    title: () => 'Swap marketplace entry closed',
    message: (p) => text(p.reason, 'Your marketplace entry was closed.'),
  },
  'advising.readyForReview': {
    audience: ADVISING, type: 'advising', recipients: USERS, ref: ref('AdvisingSchedule'),
    title: () => 'Your advising schedule is ready',
    message: () => 'Your advisor has finished your schedule. Review it and request a slot change if you need one.',
  },
  'slotChange.decided': {
    audience: ADVISING, type: 'advising', recipients: USERS, ref: ref('SlotChangeRequest'),
    title: (p) => `Slot change ${decision(p)}`,
    message: (p) => `Your slot-change request${forCourse(p)} was ${decision(p)}.${withNote(p)}`,
  },
  'schedule.processed': {
    audience: ADVISING, type: 'schedule', recipients: USERS, ref: ref('AdvisingSchedule'),
    title: () => 'Your schedule is final',
    message: () => 'Your advising schedule was processed. You can view and download it now.',
  },
  'schedule.reopened': {
    audience: ADVISING, type: 'schedule', recipients: USERS, ref: ref('AdvisingSchedule'),
    title: () => 'Your schedule was reopened',
    message: (p) => `Your advisor reopened your schedule and it is hidden until it is ready again.${withNote(p)}`,
  },
  'extraHours.decided': {
    audience: ADVISING, type: 'request', recipients: USERS, ref: ref('ExtraHoursRequest'),
    title: (p) => `Extra hours ${decision(p)}`,
    message: (p) => `Your extra-hours request was ${decision(p)}.${p.decision === 'approved' ? ' Choose how to pay to confirm it.' : ''}${withNote(p)}`,
  },
  'payment.paid': {
    audience: ADVISING, type: 'payment', recipients: USERS, ref: ref('FinancialRecord'),
    title: () => 'Payment received',
    message: (p) => `Your payment of EGP ${text(p.amount, '0')} was received.`,
  },
  'payment.deferred': {
    audience: ADVISING, type: 'payment', recipients: USERS, ref: ref('FinancialRecord'),
    title: () => 'Charge deferred',
    message: (p) => `EGP ${text(p.amount, '0')} was added to your next installment.`,
  },
  'payment.refunded': {
    audience: ADVISING, type: 'payment', recipients: USERS, ref: ref('FinancialRecord'),
    title: () => 'Refund issued',
    message: (p) => `EGP ${text(p.amount, '0')} was refunded to your wallet.${withNote(p)}`,
  },
  'payment.deferralCancelled': {
    audience: ADVISING, type: 'payment', recipients: USERS, ref: ref('FinancialRecord'),
    title: () => 'Deferred charge cancelled',
    message: (p) => `EGP ${text(p.amount, '0')} was removed from your next installment. Nothing is due for it.${withNote(p)}`,
  },
  'graduationPlan.decided': {
    audience: ADVISING, type: 'graduation', recipients: USERS, ref: ref('GraduationPlan'),
    title: (p) => `Graduation plan ${decision(p)}`,
    message: (p) => `Your graduation plan was ${decision(p)}.${withNote(p)}`,
  },
  'exitExam.decided': {
    audience: ADVISING, type: 'graduation', recipients: USERS, ref: ref('ExitExamRequest'),
    title: (p) => `Exit exam ${decision(p)}`,
    message: (p) => `The exit-exam request${forCourse(p)} was ${decision(p)}.${withNote(p)}`,
  },
  'examSchedule.published': {
    audience: STUDENTS, type: 'schedule', recipients: USERS, ref: ref('ExamSchedule'),
    title: () => 'Your final exam timetable is out',
    message: (p) =>
      `The final exam timetable${p.termLabel ? ` for ${p.termLabel}` : ''} is published. Open My exams to see your dates and rooms, and sync them to Google Calendar from there.`,
  },

  // ---- Advisors (REQ-119) ----
  'advisor.studentAssigned': {
    audience: ADVISOR, type: 'advising', recipients: USERS,
    title: () => 'New advising student',
    message: (p) => `${text(p.studentName, 'A student')} was assigned to you.`,
  },
  'slotChange.submitted': {
    audience: ADVISOR, type: 'advising', recipients: USERS, ref: ref('SlotChangeRequest'),
    title: () => 'Slot-change request submitted',
    message: (p) => `${text(p.studentName, 'Your student')} asked to change a slot${forCourse(p)}.`,
  },
  'slotChange.withdrawn': {
    audience: ADVISOR, type: 'advising', recipients: USERS, ref: ref('SlotChangeRequest'),
    title: () => 'Slot-change request withdrawn',
    message: (p) => `${text(p.studentName, 'Your student')} withdrew a slot-change request${forCourse(p)}.`,
  },

  // ---- Advisor office hours: sent about 24 hours before a booked meeting, to the student and to the advisor ----
  'advisorMeeting.reminder': {
    audience: Object.freeze([...ADVISING, ...ADVISOR]), type: 'advising', recipients: USERS, ref: ref('AdvisorMeeting'),
    title: () => 'Advisor meeting reminder',
    message: (p) => `Your meeting with ${text(p.withName, 'your advisor')} is on ${text(p.when, 'the booked time')}.`,
  },

  // ---- Coordinators (REQ-120) ----
  'graduationPlan.submitted': {
    audience: COORDINATOR, type: 'graduation', recipients: COORDINATORS, ref: ref('GraduationPlan'),
    title: () => 'Graduation plan submitted',
    message: (p) => `${text(p.advisorName, 'An advisor')} submitted a graduation plan for ${text(p.studentName, 'a student')}.`,
  },
  'exitExam.requested': {
    audience: COORDINATOR, type: 'graduation', recipients: COORDINATORS, ref: ref('ExitExamRequest'),
    title: () => 'Exit-exam request needs a decision',
    message: (p) => `${text(p.advisorName, 'An advisor')} requested an exit exam${forCourse(p)}.`,
  },
  'mandatoryRemoval.requested': {
    audience: COORDINATOR, type: 'request', recipients: COORDINATORS, ref: ref('MandatoryRemovalRequest'),
    title: () => 'Mandatory-course removal needs a decision',
    message: (p) => `${text(p.advisorName, 'An advisor')} asked to remove a mandatory course${forCourse(p)}.`,
  },
  'mandatoryRemoval.decided': {
    audience: ADVISOR, type: 'request', recipients: USERS, ref: ref('MandatoryRemovalRequest'),
    title: (p) => `Mandatory-course removal ${decision(p)}`,
    message: (p) => `Your request to remove a mandatory course${forCourse(p)} was ${decision(p)}.${withNote(p)}`,
  },
  // To the advising student: an approved removal took a course out of the schedule they are reviewing (REQ-069)
  'mandatoryRemoval.scheduleChanged': {
    audience: ADVISING, type: 'advising', recipients: USERS, ref: ref('AdvisingSchedule'),
    title: (p) => `${text(p.courseCode, 'A course')} was removed from your schedule`,
    message: (p) =>
      `The Coordinator approved removing ${text(p.courseCode, 'a mandatory course')} from your mandatory courses, so it is no longer in the schedule you are reviewing.${
        p.closedSlotChanges ? ` Your open slot-change request${p.closedSlotChanges > 1 ? 's' : ''} for it ${p.closedSlotChanges > 1 ? 'were' : 'was'} closed.` : ''
      }`,
  },
  'extraHours.requested': {
    audience: COORDINATOR, type: 'request', recipients: COORDINATORS, ref: ref('ExtraHoursRequest'),
    title: () => 'Extra-hours request needs a decision',
    message: (p) => `${text(p.advisorName, 'An advisor')} requested extra hours for ${text(p.studentName, 'a student')}.`,
  },
  'reversal.requested': {
    audience: COORDINATOR, type: 'payment', recipients: COORDINATORS, ref: ref('FinancialRecord'),
    title: () => 'Financial reversal needs action',
    message: (p) => `${text(p.studentName, 'A student')} asked to cancel extra hours and ${p.refund ? 'get a refund' : 'remove the deferred charge'}.${withNote(p)}`,
  },
  'reversal.rejected': {
    audience: ADVISING, type: 'payment', recipients: USERS, ref: ref('FinancialRecord'),
    title: () => 'Cancellation request rejected',
    message: (p) => `Your request to cancel your extra hours was rejected, so nothing changed.${withNote(p)}`,
  },

  // ---- Reminders (REQ-121), sent by the reminder job ----
  'advising.deadlineReminder': {
    audience: STAFF_REMINDED, type: 'advising', recipients: USERS,
    title: () => 'Advising deadline is close',
    message: (p) =>
      `${text(p.count, 'Some')} advising student(s) still have no processed schedule. The advising deadline is ${text(p.deadline, 'soon')}.`,
  },
});

export const NOTIFICATION_EVENT_KEYS = Object.freeze(Object.keys(NOTIFICATION_EVENTS));
