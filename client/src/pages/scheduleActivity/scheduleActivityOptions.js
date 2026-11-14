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
