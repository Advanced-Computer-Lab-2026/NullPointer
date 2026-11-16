import dayjs from 'dayjs';

// Settlement options and statuses the server accepts (REQ-100). Keep aligned with the financial-records API.
export const OPTION_OPTIONS = [
  { value: 'pay_now', label: 'Pay now' },
  { value: 'next_installment', label: 'Next installment' },
];
export const STATUS_OPTIONS = [
  { value: 'paid', label: 'Paid' },
  { value: 'deferred', label: 'Deferred' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'refunded', label: 'Refunded' },
];

const OPTION_LABELS = Object.fromEntries(OPTION_OPTIONS.map((o) => [o.value, o.label]));
// Same wording as the student's own extra-hours pages (pages/myExtraHours/format.js), so staff and students see one name.
const METHOD_LABELS = { wallet: 'Wallet', gateway: 'Card (online)' };
const REFERENCE_TYPE_LABELS = { transaction: 'Transaction', deferred_charge: 'Deferred charge' };

// "next_installment" -> "Next installment"; unknown or empty -> "-"
export const optionLabel = (option) => OPTION_LABELS[option] ?? '-';
// "gateway" -> "Card (online)"; empty (a deferral) -> '' (no second line)
export const methodLabel = (method) => METHOD_LABELS[method] ?? '';
// "deferred_charge" -> "Deferred charge"; empty -> ''
// A filter value from the URL only when it is one the server accepts; a hand-edited value is ignored, not sent.
export const knownValue = (value, options) => (options.some((o) => o.value === value) ? value : undefined);

export const referenceTypeLabel = (type) => REFERENCE_TYPE_LABELS[type] ?? '';

// REQ-099: the search text as sent to the server, trimmed and at most 100 characters; empty -> undefined
export const SEARCH_MAX = 100;
export const searchParam = (value) => String(value ?? '').trim().slice(0, SEARCH_MAX) || undefined;

// A date field value (YYYY-MM-DD) as the start or end of that local day, in ISO. An empty or invalid value (for
// example a hand-edited URL) gives undefined, so it is not sent instead of crashing the page.
const validDay = (value) => (value && dayjs(value).isValid() ? dayjs(value) : null);
export const startOfDayIso = (value) => validDay(value)?.startOf('day').toISOString();
export const endOfDayIso = (value) => validDay(value)?.endOf('day').toISOString();

// True when both dates are set and "to" is before "from".
export const isRangeInvalid = (from, to) => Boolean(from && to && dayjs(to).isBefore(dayjs(from), 'day'));
