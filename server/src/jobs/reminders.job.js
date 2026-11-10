import { ADVISING_SCHEDULE_STATUS, REMINDER_KINDS, ROLES } from '../config/constants.js';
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
      deadline: new Date(term.advisingDeadline).toISOString(),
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

// Sends one reminder per eligible advisor and coordinator for an advising term whose deadline is within the next 7 days.
export async function runAdvisingDeadlineReminders(now = new Date()) {
  const term = await Term.findOne({
    advisingDeadline: { $gt: now, $lte: new Date(now.getTime() + REMINDER_WINDOW_DAYS * DAY_MS) },
  })
    .sort({ advisingDeadline: 1 })
    .lean();
  if (!term) return { term: null, sent: 0 };

  const schedules = await AdvisingSchedule.find({
    term: term._id,
    status: { $ne: ADVISING_SCHEDULE_STATUS.PROCESSED },
  })
    .select('student')
    .lean();
  if (!schedules.length) return { term: term._id, sent: 0 };

  const studentIds = [];
  for (const schedule of schedules) studentIds.push(schedule.student);
  const students = await Student.find({ _id: { $in: studentIds }, advisor: { $ne: null } })
    .select('_id advisor')
    .lean();

  const advisorCounts = new Map();
  const advisorsByStudent = new Map();
  for (const student of students) advisorsByStudent.set(idOf(student._id), student.advisor);
  let assignedScheduleCount = 0;
  for (const schedule of schedules) {
    const advisor = advisorsByStudent.get(idOf(schedule.student));
    if (!advisor) continue;
    assignedScheduleCount += 1;
    const advisorId = idOf(advisor);
    advisorCounts.set(advisorId, (advisorCounts.get(advisorId) ?? 0) + 1);
  }
  if (!assignedScheduleCount) return { term: term._id, sent: 0 };

  const coordinators = await User.find({ role: ROLES.COORDINATOR, isActive: true })
    .select('_id')
    .lean();
  for (const coordinator of coordinators) {
    advisorCounts.set(idOf(coordinator._id), assignedScheduleCount);
  }

  let sent = 0;
  for (const [userId, count] of advisorCounts) {
    if (await sendReminder(term, userId, count, now)) sent += 1;
  }
  return { term: term._id, sent };
}
