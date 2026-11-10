// REQ-086: the filter choices for extra-hours requests. Values match the server's constants.
export const DECISION_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

export const SETTLEMENT_OPTION_OPTIONS = [
  { value: 'pay_now', label: 'Pay now' },
  { value: 'next_installment', label: 'Next installment' },
];

// "not_started" means the student has not settled yet (the request is not approved, or no choice was made)
export const SETTLEMENT_NOT_STARTED = 'not_started';
export const SETTLEMENT_STATUS_OPTIONS = [
  { value: SETTLEMENT_NOT_STARTED, label: 'Not started' },
  { value: 'awaiting_payment_choice', label: 'Awaiting payment choice' },
  { value: 'paid', label: 'Paid' },
  { value: 'deferred_to_next_installment', label: 'Deferred to next installment' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'refunded', label: 'Refunded' },
];

export const settlementOptionLabel = (value) =>
  SETTLEMENT_OPTION_OPTIONS.find((o) => o.value === value)?.label ?? '—';
