// Sprint 3, Smart Swap Marketplace: labels and helpers for the Coordinator page (SM-08).

export const MATCH_TYPE_LABELS = Object.freeze({ direct: 'Direct swap', cycle3: 'Double switch' });

export const MATCH_STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'expired', label: 'Expired' },
];

export const MATCH_TYPE_OPTIONS = Object.entries(MATCH_TYPE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

// "2026/2027 Winter"
export const termLabel = (term) => (term ? `${term.academicYear} ${term.season}` : '');

// The term to open by default: the one whose swap deadline is the nearest still ahead, otherwise the newest.
export function defaultTermId(terms, now = new Date()) {
  if (!terms?.length) return '';
  const upcoming = terms
    .filter((term) => term.swapDeadline && new Date(term.swapDeadline) >= now)
    .sort((a, b) => new Date(a.swapDeadline) - new Date(b.swapDeadline));
  if (upcoming.length) return upcoming[0]._id;
  const newest = [...terms].sort((a, b) => new Date(b.termStart ?? 0) - new Date(a.termStart ?? 0));
  return newest[0]._id;
}

// "1 direct swap, 2 double switches"
export function completedHint({ completedDirect = 0, completedCycles = 0 }) {
  const direct = `${completedDirect} direct swap${completedDirect === 1 ? '' : 's'}`;
  const cycles = `${completedCycles} double switch${completedCycles === 1 ? '' : 'es'}`;
  return `${direct}, ${cycles}`;
}

// True once a date has passed (false when there is no date).
export const isPast = (date, now = new Date()) => Boolean(date) && new Date(date) < now;

// A short summary of what "Run matching now" did.
export function runSummary({ created = 0, completed = 0, closed = 0 }) {
  if (!created && !closed) return 'Matching ran. No new matches were found';
  const parts = [];
  if (created) parts.push(`${created} new match${created === 1 ? '' : 'es'}`);
  if (completed) parts.push(`${completed} completed at once`);
  if (closed) parts.push(`${closed} outdated entr${closed === 1 ? 'y' : 'ies'} closed`);
  return `Matching ran: ${parts.join(', ')}`;
}
