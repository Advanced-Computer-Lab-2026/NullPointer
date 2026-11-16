import dayjs from 'dayjs';

// The two actions the server records (REQ-123). Keep aligned with the schedule-activity API.
export const ACTIVITY_ACTIONS = { PROCESSED: 'processed', REOPENED: 'reopened' };
export const ACTION_OPTIONS = [
  { value: ACTIVITY_ACTIONS.PROCESSED, label: 'Processed' },
  { value: ACTIVITY_ACTIONS.REOPENED, label: 'Reopened' },
];

// A date field value (YYYY-MM-DD) as the start or end of that local day, in ISO. An empty or invalid value (for
// example a hand-edited URL) gives undefined, so it is not sent instead of crashing the page.
const validDay = (value) => (value && dayjs(value).isValid() ? dayjs(value) : null);
export const startOfDayIso = (value) => validDay(value)?.startOf('day').toISOString();
export const endOfDayIso = (value) => validDay(value)?.endOf('day').toISOString();

// True when both dates are set and "to" is before "from".
export const isRangeInvalid = (from, to) => Boolean(from && to && dayjs(to).isBefore(dayjs(from), 'day'));

// REQ-125: the server accepts at most 100 characters of search text.
export const SEARCH_MAX_LENGTH = 100;
// The server exports at most this many rows, newest first (EXPORT_ROW_LIMIT in scheduleActivity.service.js).
export const EXPORT_ROW_LIMIT = 5000;

// The filters on screen as API params, shared by the list and the CSV export (REQ-126) so both always match.
// Empty values are left out (undefined is not sent).
export const buildFilterParams = (values) => ({
  student: values.student || undefined,
  action: values.action || undefined,
  from: startOfDayIso(values.from),
  to: endOfDayIso(values.to),
  q: values.q?.trim().slice(0, SEARCH_MAX_LENGTH) || undefined,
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
