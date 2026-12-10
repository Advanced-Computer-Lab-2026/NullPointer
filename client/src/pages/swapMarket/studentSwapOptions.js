import dayjs from 'dayjs';
import { MATCH_TYPE_LABELS } from './swapMarketOptions';
import { WEEK_DAYS } from '../../utils/scheduleConstants';

// Sprint 3, Smart Swap Marketplace: labels and helpers for the normal student's pages (SM-01, 02, 04, 07).

export const MAX_CHOICES = 3;

// The status the student sees (rule 11) -> the StatusChip it is drawn with. `status` picks the colour from the shared
// tone list, `label` is the text.
const ENTRY_CHIPS = Object.freeze({
  searching: { status: 'searching', label: 'Searching' },
  match_found: { status: 'pending', label: 'Match found' },
  waiting_for_others: { status: 'awaiting', label: 'Waiting for others' },
  completed: { status: 'completed', label: 'Completed' },
  cancelled: { status: 'cancelled', label: 'Cancelled' },
  expired: { status: 'expired', label: 'Expired' },
  withdrawn: { status: 'withdrawn', label: 'Withdrawn' },
});

export const entryChip = (displayStatus) =>
  ENTRY_CHIPS[displayStatus] ?? { status: displayStatus, label: undefined };

// Where an entry is in its flow, for the WorkflowStepper: Searching > Match found > Confirmed > Moved.
export const ENTRY_STEPS = ['Searching', 'Match found', 'Confirmed', 'Moved'];
export function entryStep(displayStatus) {
  switch (displayStatus) {
    case 'match_found':
      return { activeStep: 1, failed: false };
    case 'waiting_for_others':
      return { activeStep: 2, failed: false };
    case 'completed':
      return { activeStep: ENTRY_STEPS.length, failed: false };
    case 'searching':
      return { activeStep: 0, failed: false };
    default:
      return { activeStep: 0, failed: true }; // cancelled, expired, withdrawn
  }
}

// True while the entry still counts as active (searching or in a pending match).
export const isActiveEntry = (entry) =>
  Boolean(entry) && (entry.status === 'searching' || entry.status === 'on_hold');

const EVENT_LABELS = Object.freeze({
  joined: 'Joined the marketplace',
  edited: 'Changed my groups',
  matched: 'Match found',
  confirmed: 'Confirmed the match',
  declined: 'Declined the match',
  released: 'Match cancelled, back to searching',
  completed: 'Swap completed',
  withdrawn: 'Left the marketplace',
  expired: 'Entry expired',
});

// One timeline line: what happened, in plain words.
export function eventLabel(event) {
  if (event.event === 'confirmed' && event.note === 'Auto-accepted')
    return 'Confirmed automatically';
  if (event.event === 'withdrawn' && event.note) return 'Entry closed';
  if (event.event === 'declined' && event.note) return 'Declined the match and kept searching';
  return EVENT_LABELS[event.event] ?? event.event;
}

export const typeLabel = (type) => MATCH_TYPE_LABELS[type] ?? type;
export const choiceText = (rank) => `your #${rank} choice`;
export const termLabel = (term) =>
  term?.academicYear ? `${term.academicYear} ${term.season}` : '';
export const when = (date) => (date ? dayjs(date).format('D MMM YYYY, HH:mm') : '-');

// "Group 2". The major and semester are added only when they differ from the student's own group (`own`), which
// happens when another cohort has exactly the same courses: "Group 2 (DMET, semester 5)".
export function groupLabel(group, own = null) {
  const base = `Group ${group?.groupNumber ?? '-'}`;
  const other =
    group?.major && own?.major && (group.major !== own.major || group.semester !== own.semester);
  return other ? `${base} (${group.major}, semester ${group.semester})` : base;
}

// A one-line hint about a group's week: which days are free ("Thursday off", "Sunday and Thursday off",
// "No day off") and how many sessions it has.
export function weekHint(sessions = []) {
  const days = new Set(sessions.map((s) => s.day));
  const off = WEEK_DAYS.filter((d) => !days.has(d));
  let free = 'No day off';
  if (off.length === 1) free = `${off[0]} off`;
  else if (off.length === 2) free = `${off[0]} and ${off[1]} off`;
  else if (off.length > 2) free = `${off.length} days off`;
  return `${free} · ${sessions.length} session${sessions.length === 1 ? '' : 's'}`;
}

// "5 h 20 min left", "12 min left" or "Time is up" until a deadline.
export function timeLeft(deadline, now = Date.now()) {
  const minutes = dayjs(deadline).diff(dayjs(now), 'minute');
  if (minutes <= 0) return 'Time is up';
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min left` : `${minutes} min left`;
}

// "1 student" / "3 students"
export const students = (count) => `${count} student${count === 1 ? '' : 's'}`;

// Moves the item at `from` to `to` (drag and drop); the others keep their order.
export function reorder(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// Moves one item of a list up (-1) or down (+1); out of range leaves it as it is.
export function move(list, index, step) {
  const target = index + step;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
