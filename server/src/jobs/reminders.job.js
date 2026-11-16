import {
  ADVISING_SCHEDULE_STATUS,
  REMINDER_KINDS,
  ROLES,
  UNIVERSITY_TIMEZONE,
} from '../config/constants.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import ReminderLog from '../models/ReminderLog.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { notifyEvent } from '../services/notification.service.js';

// The reminder is sent only in the last 7 days before the advising deadline.
export const REMINDER_WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// Extracts a stable id from either a populated document or an ObjectId.
const idOf = (value) => String(value?._id ?? value ?? '');

// Builds the once-per-term key for a recipient's advising-deadline reminder.
const reminderKey = (termId, userId) => `${REMINDER_KINDS.ADVISING_DEADLINE}:${termId}:${userId}`;

// Reserves a recipient's reminder before notifying so concurrent job runs cannot duplicate it,
// and releases the reservation if the notification was not delivered.
async function sendReminder(term, userId, count, now) {
  const key = reminderKey(term._id, userId);
  try {
    await ReminderLog.create({
      kind: REMINDER_KINDS.ADVISING_DEADLINE,
      user: userId,
      term: term._id,
      key,
      sentAt: now,
    });
  } catch (error) {
    if (error?.code === 11000) return false;
    throw error;
  }

  let result;
  try {
    result = await notifyEvent('advising.deadlineReminder', {
      users: [userId],
      count,
      deadline: formatDeadline(term.advisingDeadline),
    });
  } catch (error) {
    await ReminderLog.deleteOne({ key });
    throw error;
  }
  // A failed delivery is not recorded as sent, so the next run inside the 7-day window tries again.
  if (!result?.sent) {
    await ReminderLog.deleteOne({ key });
    return false;
  }
  return true;
}

// The deadline as people read it: "22 Nov 2026, 23:59", in the university's time zone (never a raw UTC timestamp).
const deadlineFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: UNIVERSITY_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
export const formatDeadline = (date) => deadlineFormat.format(new Date(date));

// REQ-121: "assigned schedules that remain open" = every advising student who has an advisor and whose schedule for the
// advising term is not processed yet. A student with no schedule at all (Not Started) counts too: the advisor still has
// to build it before the deadline. Deactivated student accounts are left out.
// Sends one reminder per advisor with open students and per active coordinator, for the advising term whose deadline
// is within the next 7 days.
export async function runAdvisingDeadlineReminders(now = new Date()) {
  const term = await Term.findOne({
    advisingDeadline: { $gt: now, $lte: new Date(now.getTime() + REMINDER_WINDOW_DAYS * DAY_MS) },
  })
    .sort({ advisingDeadline: 1 })
    .lean();
  if (!term) return { term: null, sent: 0 };

  const assigned = await Student.find({ advisor: { $ne: null } })
    .select('_id advisor user')
    .lean();
  if (!assigned.length) return { term: term._id, sent: 0 };

  const activeUsers = await User.find({
    _id: { $in: assigned.map((student) => student.user) },
    role: ROLES.ADVISING_STUDENT,
    isActive: true,
  })
    .select('_id')
    .lean();
  const active = new Set(activeUsers.map((user) => idOf(user._id)));
  const students = assigned.filter((student) => active.has(idOf(student.user)));
  if (!students.length) return { term: term._id, sent: 0 };

  const processed = await AdvisingSchedule.find({
    term: term._id,
    student: { $in: students.map((student) => student._id) },
    status: ADVISING_SCHEDULE_STATUS.PROCESSED,
  })
    .select('student')
    .lean();
  const done = new Set(processed.map((schedule) => idOf(schedule.student)));

  const counts = new Map();
  let open = 0;
  for (const student of students) {
    if (done.has(idOf(student._id))) continue;
    open += 1;
    const advisorId = idOf(student.advisor);
    counts.set(advisorId, (counts.get(advisorId) ?? 0) + 1);
  }
  if (!open) return { term: term._id, sent: 0 };

  const coordinators = await User.find({ role: ROLES.COORDINATOR, isActive: true })
    .select('_id')
    .lean();
  for (const coordinator of coordinators) counts.set(idOf(coordinator._id), open);

  let sent = 0;
  for (const [userId, count] of counts) {
    if (await sendReminder(term, userId, count, now)) sent += 1;
  }
  return { term: term._id, sent };
}
