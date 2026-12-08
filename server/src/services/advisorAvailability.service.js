import { ADVISOR_MEETING_RULES, SLOT_DAYS } from '../config/constants.js';
import AdvisorAvailability from '../models/AdvisorAvailability.js';
import { ApiError } from '../utils/ApiError.js';

// Advisor office hours: an Advisor reads and replaces their weekly availability. Owner: Omar Ahmed.

// "10:30" -> 630 minutes after midnight.
export const toMinutes = (time) => {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
};

const dayOrder = (day) => SLOT_DAYS.indexOf(day);

// Sorts windows Saturday to Thursday, then by start time.
const sortWindows = (windows) =>
  [...windows].sort(
    (a, b) => dayOrder(a.day) - dayOrder(b.day) || toMinutes(a.startTime) - toMinutes(b.startTime),
  );

// Checks windows a Joi schema cannot: each one ends after it starts, both ends fall on a quarter hour (so it splits
// into whole 15-minute meetings), and two windows of the same day do not overlap. Touching windows (10:00-11:00 and
// 11:00-12:00) are fine. Returns the windows sorted, or throws 400 with one detail per bad window.
export function checkWindows(windows) {
  const step = ADVISOR_MEETING_RULES.slotMinutes;
  const details = [];
  windows.forEach((window, index) => {
    const start = toMinutes(window.startTime);
    const end = toMinutes(window.endTime);
    if (end <= start) {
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
      previous.day === current.day &&
      toMinutes(current.startTime) < toMinutes(previous.endTime)
    ) {
      const index = windows.indexOf(current);
      details.push({
        path: `windows.${index}.startTime`,
        message: `${current.day} ${current.startTime}-${current.endTime} overlaps ${previous.startTime}-${previous.endTime}.`,
      });
    }
  }
  if (details.length) throw ApiError.badRequest('Some availability windows overlap', details);
  return sorted;
}

const present = (doc) => ({
  windows: sortWindows(doc?.windows ?? []).map(({ day, startTime, endTime }) => ({
    day,
    startTime,
    endTime,
  })),
  slotMinutes: ADVISOR_MEETING_RULES.slotMinutes,
  updatedAt: doc?.updatedAt ?? null,
});

// The windows of one advisor (by User id), sorted. An advisor who never saved any has none.
export async function findAdvisorWindows(advisorUserId) {
  const doc = await AdvisorAvailability.findOne({ advisor: advisorUserId }).lean();
  return present(doc).windows;
}

export async function getMyAvailability(advisor) {
  const doc = await AdvisorAvailability.findOne({ advisor: advisor._id }).lean();
  return present(doc);
}

// Replaces every window at once. Meetings already booked are not touched.
export async function saveMyAvailability(advisor, { windows }) {
  const sorted = checkWindows(windows);
  const doc = await AdvisorAvailability.findOneAndUpdate(
    { advisor: advisor._id },
    { $set: { windows: sorted, updatedBy: advisor._id } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return present(doc);
}
