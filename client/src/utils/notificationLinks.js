import { ROLES } from './constants';

// REQ-117, 119, 120, 121: where a notification's "Open" button goes. Keyed by the event key the server stores on the
// notification (`event`, from server/src/config/notificationEvents.js); `id` is the notification's `ref.id`, the request
// it is about. A function may also look at the viewer's role (a reminder goes to advisors and coordinators). An event
// without an entry (or an old notification without `event`) has no button.
const withId = (base) => (id) => (id ? `${base}/${encodeURIComponent(id)}` : base);

const LINKS = {
  // Normal students (REQ-117)
  'swap.requested': () => '/swap-requests',
  'swap.completed': () => '/swap-requests',
  'swap.expired': () => '/swap-requests',
  // Smart Swap Marketplace (Sprint 3): a match opens its page, a closed entry opens My swap
  'swapMarket.matchFound': withId('/swap-market/matches'),
  'swapMarket.completed': withId('/swap-market/matches'),
  'swapMarket.cancelled': withId('/swap-market/matches'),
  'swapMarket.expired': withId('/swap-market/matches'),
  'swapMarket.entryClosed': () => '/swap-market',
  // Advising students (REQ-117)
  'advising.readyForReview': () => '/my-schedule',
  'schedule.processed': () => '/my-schedule',
  'schedule.reopened': () => '/my-schedule',
  'mandatoryRemoval.scheduleChanged': () => '/my-schedule',
  'slotChange.decided': () => '/slot-change-requests',
  'extraHours.decided': withId('/my-extra-hours-requests'),
  'payment.paid': withId('/extra-hours-payments'),
  'payment.deferred': () => '/extra-hours-payments',
  'payment.refunded': () => '/extra-hours-payments',
  'payment.deferralCancelled': () => '/extra-hours-payments',
  // REQ-102: the rejection note is shown on the request's settlement page, reached from this list
  'reversal.rejected': () => '/extra-hours-settlement',
  'graduationPlan.decided': () => '/my-graduation-plan',
  'exitExam.decided': withId('/my-exit-exam-requests'),
  // Advisors (REQ-119)
  'advisor.studentAssigned': () => '/advising-students',
  'slotChange.submitted': withId('/slot-change-reviews'),
  'slotChange.withdrawn': withId('/slot-change-reviews'),
  // Advisor meeting reminder, sent to the student and to the advisor
  'advisorMeeting.reminder': (_id, role) => (role === ROLES.ADVISOR ? '/meetings' : '/advisor-meetings'),
  // Coordinators (REQ-120)
  'graduationPlan.submitted': withId('/graduation-reviews'),
  'exitExam.requested': () => '/exit-exam-reviews',
  'mandatoryRemoval.requested': withId('/mandatory-removals'),
  'extraHours.requested': withId('/extra-hours-requests'),
  'reversal.requested': () => '/extra-hours-refunds',
  // Reminders (REQ-121)
  'advising.deadlineReminder': (_id, role) => (role === ROLES.COORDINATOR ? '/pending-work' : '/advising-schedules'),
};

// The page a notification opens for this viewer, or null.
export function notificationLink(notification, role) {
  const link = LINKS[notification?.event];
  return link ? link(notification.ref?.id, role) : null;
}

export const LINKED_EVENTS = Object.freeze(Object.keys(LINKS));
