import { UNIVERSITY_TIMEZONE } from '../../config/constants.js';
import {
  DEFAULT_EXAM_PERIODS,
  DEFAULT_EXCLUDED_WEEKDAYS,
  EXAM_WEEKDAYS,
  MAX_EXAM_WINDOW_DAYS,
} from '../../config/examSchedule.js';

// Exam window dates (Sprint 3 final exam schedule). PURE helpers, no database.
// An exam date is a calendar day, stored as that day's UTC midnight (2027-01-10T00:00:00.000Z) and compared by its
// "YYYY-MM-DD" key, so it never shifts with a time zone.

export const DAY_MS = 24 * 60 * 60 * 1000;

// "YYYY-MM-DD" of a date-only value (its UTC calendar day).
export const dateKey = (value) => new Date(value).toISOString().slice(0, 10);

// UTC midnight of a "YYYY-MM-DD" string, a Date or an ISO date-time (its UTC calendar day).
export function toDateOnly(value) {
  const key = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dateKey(value);
  return new Date(`${key}T00:00:00.000Z`);
}

export const weekdayOf = (value) => EXAM_WEEKDAYS[toDateOnly(value).getUTCDay()];

// Calendar days from `from` to `to` (both date-only).
export const daysBetween = (from, to) => Math.round((toDateOnly(to) - toDateOnly(from)) / DAY_MS);

// Accepts a weekday name ("Friday", any case) or a JavaScript day number (0 = Sunday ... 6 = Saturday).
export function weekdayName(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return EXAM_WEEKDAYS[value] ?? null;
  const text = String(value ?? '').trim().toLowerCase();
  return EXAM_WEEKDAYS.find((day) => day.toLowerCase() === text) ?? null;
}

/**
 * The days an exam can be on: every day from startDate to endDate (both included) that is neither an excluded
 * weekday nor an excluded date. dayIndex = calendar days since startDate (gaps are real days).
 * @returns {{ date: Date, key: string, dayIndex: number, weekday: string }[]}
 */
export function usableDays({ startDate, endDate, excludedWeekdays = [], excludedDates = [] }) {
  const start = toDateOnly(startDate);
  const length = daysBetween(start, endDate) + 1;
  const offWeekdays = new Set(excludedWeekdays.map(weekdayName));
  const offDates = new Set(excludedDates.map(dateKey));
  const days = [];
  for (let i = 0; i < Math.min(length, MAX_EXAM_WINDOW_DAYS * 2); i += 1) {
    const date = new Date(start.getTime() + i * DAY_MS);
    const key = dateKey(date);
    const weekday = EXAM_WEEKDAYS[date.getUTCDay()];
    if (offWeekdays.has(weekday) || offDates.has(key)) continue;
    days.push({ date, key, dayIndex: i, weekday });
  }
  return days;
}

// Every (day, period) slot of the window, in time order.
export const buildSlots = (days, periods) =>
  days.flatMap((day) => periods.map((_period, period) => ({ dayIndex: day.dayIndex, period })));

// "YYYY-MM-DD" of an instant in the university's time zone.
export function localDateKey(instant, timeZone = UNIVERSITY_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(instant),
  );
}

/**
 * The settings the page starts from for a term: the day after teaching ends (Cairo calendar day) to the day the term
 * ends, without Fridays, three periods, unlimited seats. A window longer than the maximum is shortened.
 */
export function defaultSettings(term) {
  let startDate = null;
  let endDate = null;
  if (term?.teachingEnd && term?.termEnd) {
    startDate = new Date(toDateOnly(localDateKey(term.teachingEnd)).getTime() + DAY_MS);
    endDate = toDateOnly(localDateKey(term.termEnd));
    if (endDate < startDate) endDate = startDate;
    if (daysBetween(startDate, endDate) + 1 > MAX_EXAM_WINDOW_DAYS) {
      endDate = new Date(startDate.getTime() + (MAX_EXAM_WINDOW_DAYS - 1) * DAY_MS);
    }
  }
  return {
    startDate,
    endDate,
    excludedWeekdays: [...DEFAULT_EXCLUDED_WEEKDAYS],
    excludedDates: [],
    periods: DEFAULT_EXAM_PERIODS.map((p) => ({ ...p })),
    seatsPerPeriod: null,
  };
}
