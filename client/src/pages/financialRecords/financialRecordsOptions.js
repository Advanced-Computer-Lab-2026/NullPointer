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

// The server exports at most this many rows, newest first (REQ-127).
export const EXPORT_ROW_LIMIT = 5000;

// The filters on screen as API params, shared by the list and the CSV export (REQ-127) so both always match.
// Empty values and values the server does not accept are left out (undefined is not sent).
export const buildFilterParams = (values) => ({
  q: searchParam(values.q),
  option: knownValue(values.option, OPTION_OPTIONS),
  status: knownValue(values.status, STATUS_OPTIONS),
  from: startOfDayIso(values.from),
  to: endOfDayIso(values.to),
});

// Saves a downloaded file (for example the CSV export) under the server's file name.
export function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// The last 8 characters of an id, upper case, the same short code the server gives requests: "...65f1a2b3" -> "65F1A2B3"
export const shortId = (id) => (id ? String(id).slice(-8).toUpperCase() : '');
