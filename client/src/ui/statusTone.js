// The ONE mapping from a status text to a colour. Every status shown to a user goes through <StatusChip status="..." />.
// Add a new status to the right list here; never colour a status by hand on a page.
const TONES = {
  success: [
    'active',
    'approved',
    'accepted',
    'completed',
    'processed',
    'paid',
    'passed',
    'published',
    'confirmed',
    'connected',
    'schedule assigned',
    'swap completed',
    'resolved',
    'refunded',
    'granted',
    'verified',
  ],
  warning: [
    'pending',
    'pending approval',
    'awaiting payment choice',
    'change request pending',
    'swap request open',
    'ready for student review',
    'ready_for_review',
    'ready to process',
    'deferred to next installment',
    'reopened',
    'probation',
    'open',
    'submitted',
    'in review',
    'under review',
    'awaiting',
  ],
  error: [
    'rejected',
    'declined',
    'failed',
    'expired',
    'swap expired',
    'cancelled',
    'canceled',
    'overdue',
    'blocked',
    'inactive',
    'revoked',
    'unattended',
    'reversed',
    'error',
  ],
  info: ['current', 'in progress', 'draft', 'not started', 'swap withdrawn', 'withdrawn', 'new'],
};

const LOOKUP = new Map(
  Object.entries(TONES).flatMap(([tone, names]) => names.map((name) => [name, tone])),
);

const normalise = (status) =>
  String(status ?? '')
    .replace(/_/g, ' ')
    .trim()
    .toLowerCase();

// "ready_for_review" -> "Ready for review"
export const humanise = (status) => {
  const text = String(status ?? '')
    .replace(/_/g, ' ')
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '-';
};

export function statusTone(status) {
  return (
    LOOKUP.get(normalise(status)) ?? LOOKUP.get(String(status ?? '').toLowerCase()) ?? 'default'
  );
}
