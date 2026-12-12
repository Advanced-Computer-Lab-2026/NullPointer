import { ADVISOR_MEETING_RULES, SLOT_DAYS, UNIVERSITY_TIMEZONE } from '../config/constants.js';
import AdvisorAvailability from '../models/AdvisorAvailability.js';
import { ApiError } from '../utils/ApiError.js';
import { isCalendarDate, startOfLocalDay } from '../utils/localDay.js';

// Advisor office hours: an Advisor reads and replaces their dated availability. Each window is used once and is
// left out as soon as its last 15-minute meeting time has started. Owner: Omar Ahmed.

const MINUTE_MS = 60 * 1000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// "10:30" -> 630 minutes after midnight.
export const toMinutes = (time) => {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
};

// "2026-12-19" -> "Saturday".
export const weekdayOf = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

// True once the last 15-minute meeting of the window has started (Cairo time). A window saved before windows had a
// date has none and counts as over.
export const isOver = (window, now = new Date()) => {
  if (!window?.date) return true;
  const lastStart = toMinutes(window.endTime) - ADVISOR_MEETING_RULES.slotMinutes;
  return startOfLocalDay(window.date).getTime() + lastStart * MINUTE_MS <= now.getTime();
};

// Cairo calendar date of an instant, "YYYY-MM-DD".
const localDate = (instant) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: UNIVERSITY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);

// "2026-12-13", 6 -> "2026-12-19".
const addDays = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

// The last date office hours can be added for: today + 6 days, the same week students can book in.
const lastDateOf = (now) => addDays(localDate(now), ADVISOR_MEETING_RULES.bookingWindowDays - 1);

// Sorts windows by date, then by start time.
const sortWindows = (windows) =>
  [...windows].sort(
    (a, b) =>
      String(a.date).localeCompare(String(b.date)) ||
      toMinutes(a.startTime) - toMinutes(b.startTime),
  );

// Checks windows a Joi schema cannot: the date is real, falls Saturday to Thursday and is at most 6 days ahead, each window ends after it
// starts, both ends fall on a quarter hour (so it splits into whole 15-minute meetings), and two windows of the same
// date do not overlap. Touching windows (10:00-11:00 and 11:00-12:00) are fine. Returns the windows sorted, or throws
// 400 with one detail per bad window.
export function checkWindows(windows, now = new Date()) {
  const lastDate = lastDateOf(now);
  const step = ADVISOR_MEETING_RULES.slotMinutes;
  const details = [];
  windows.forEach((window, index) => {
    const start = toMinutes(window.startTime);
    const end = toMinutes(window.endTime);
    if (!isCalendarDate(window.date)) {
      details.push({ path: `windows.${index}.date`, message: 'Pick a real date.' });
    } else if (!SLOT_DAYS.includes(weekdayOf(window.date))) {
      details.push({
        path: `windows.${index}.date`,
        message: 'Office hours can be on Saturday to Thursday only.',
      });
    } else if (window.date > lastDate) {
      details.push({
        path: `windows.${index}.date`,
        message: `Office hours can be added for the next ${ADVISOR_MEETING_RULES.bookingWindowDays} days only.`,
      });
    } else if (end <= start) {
      details.push({
        path: `windows.${index}.endTime`,
        message: 'The end time must be after the start time.',
      });
    } else if (start % step !== 0 || end % step !== 0) {
      details.push({
        path: `windows.${index}.startTime`,
        message:
          'Start and end times must be on a quarter hour (for example 10:00, 10:15, 10:30 or 10:45).',
      });
    }
  });
  if (details.length) throw ApiError.badRequest('Some availability times are not valid', details);

  const sorted = sortWindows(windows);
  for (let i = 1; i < sorted.length; i += 1) {
    const previous = sorted[i - 1];
    const current = sorted[i];
    if (
      previous.date === current.date &&
      toMinutes(current.startTime) < toMinutes(previous.endTime)
    ) {
      const index = windows.indexOf(current);
      details.push({
        path: `windows.${index}.startTime`,
        message: `${weekdayOf(current.date)} ${current.date} ${current.startTime}-${current.endTime} overlaps ${previous.startTime}-${previous.endTime}.`,
      });
    }
  }
  if (details.length) throw ApiError.badRequest('Some availability windows overlap', details);
  return sorted;
}

// Only windows that are not over yet, sorted, each with its weekday.
const present = (doc, now) => ({
  windows: sortWindows((doc?.windows ?? []).filter((window) => !isOver(window, now))).map(
    ({ date, startTime, endTime }) => ({ date, day: weekdayOf(date), startTime, endTime }),
  ),
  slotMinutes: ADVISOR_MEETING_RULES.slotMinutes,
  updatedAt: doc?.updatedAt ?? null,
});

// The windows of one advisor (by User id) that are not over yet, sorted. An advisor who never saved any has none.
export async function findAdvisorWindows(advisorUserId, now = new Date()) {
  const doc = await AdvisorAvailability.findOne({ advisor: advisorUserId }).lean();
  return present(doc, now).windows;
}

export async function getMyAvailability(advisor, now = new Date()) {
  const doc = await AdvisorAvailability.findOne({ advisor: advisor._id }).lean();
  return present(doc, now);
}

// Replaces every window at once. Windows that are already over are dropped, so a list loaded before one of its
// times started still saves. Meetings already booked are not touched.
export async function saveMyAvailability(advisor, { windows }, now = new Date()) {
  const sorted = checkWindows(windows, now).filter((window) => !isOver(window, now));
  const doc = await AdvisorAvailability.findOneAndUpdate(
    { advisor: advisor._id },
    {
      $set: {
        windows: sorted.map(({ date, startTime, endTime }) => ({ date, startTime, endTime })),
        updatedBy: advisor._id,
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return present(doc, now);
}
