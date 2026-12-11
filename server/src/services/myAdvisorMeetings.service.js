import {
  ADVISOR_MEETING_RULES,
  ADVISOR_MEETING_STATUS,
  ROLES,
  SLOT_DAYS,
  UNIVERSITY_TIMEZONE,
} from '../config/constants.js';
import AdvisorMeeting from '../models/AdvisorMeeting.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { startOfLocalDay } from '../utils/localDay.js';
import { paginate } from '../utils/pagination.js';
import { findAdvisorWindows, toMinutes } from './advisorAvailability.service.js';
import { sendAdvisorMeetingReminder } from './advisorMeetingReminders.service.js';

// Advisor office hours: an advising student sees their advisor's free 15-minute times, books one, and cancels or
// reschedules it until 2 hours before it starts. There is no check against the student's classes (agreed rule).
// Owner: Omar Ahmed.

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const { BOOKED, CANCELLED } = ADVISOR_MEETING_STATUS;

const pad = (n) => String(n).padStart(2, '0');
const idOf = (value) => String(value?._id ?? value ?? '');

// Today's calendar date in Cairo, "YYYY-MM-DD".
const localDate = (instant) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: UNIVERSITY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);

const addDays = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
};

const weekdayOf = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

const timeOf = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

// Every 15-minute start inside the windows, from now to the end of the booking window (today + 6 days), Saturday to
// Thursday, Cairo time. A time that has already started is left out.
export function buildSlots(windows, now = new Date()) {
  const step = ADVISOR_MEETING_RULES.slotMinutes;
  const today = localDate(now);
  const slots = [];
  for (let offset = 0; offset < ADVISOR_MEETING_RULES.bookingWindowDays; offset += 1) {
    const date = addDays(today, offset);
    const day = weekdayOf(date);
    if (!SLOT_DAYS.includes(day)) continue;
    const midnight = startOfLocalDay(date).getTime();
    for (const window of windows.filter((w) => w.day === day)) {
      const end = toMinutes(window.endTime);
      for (let minute = toMinutes(window.startTime); minute + step <= end; minute += step) {
        const startAt = new Date(midnight + minute * MINUTE_MS);
        if (startAt <= now) continue;
        slots.push({
          date,
          day,
          time: timeOf(minute),
          startAt,
          endAt: new Date(startAt.getTime() + step * MINUTE_MS),
        });
      }
    }
  }
  return slots.sort((a, b) => a.startAt - b.startAt);
}

// The free times of one advisor: their slots minus the times already booked with them.
async function freeSlotsOf(advisorId, now) {
  const slots = buildSlots(await findAdvisorWindows(advisorId), now);
  if (!slots.length) return { slots, free: [] };
  const taken = await AdvisorMeeting.find({
    advisor: advisorId,
    status: BOOKED,
    startAt: { $gte: slots[0].startAt, $lte: slots[slots.length - 1].startAt },
  })
    .select('startAt')
    .lean();
  const busy = new Set(taken.map((meeting) => new Date(meeting.startAt).getTime()));
  return { slots, free: slots.filter((slot) => !busy.has(slot.startAt.getTime())) };
}

// Finds the chosen time among the free ones: 400 when it is not one of the advisor's times at all, 409 when it was.
function pickSlot({ slots, free }, startAt) {
  const wanted = new Date(startAt).getTime();
  const slot = free.find((s) => s.startAt.getTime() === wanted);
  if (slot) return slot;
  if (slots.some((s) => s.startAt.getTime() === wanted)) {
    throw ApiError.conflict('This time was just booked. Pick another time.');
  }
  throw ApiError.badRequest('Pick one of the times offered for your advisor.');
}

async function loadStudent(user) {
  const student = await Student.findOne({ user: user._id }).select('_id advisor').lean();
  if (!student) throw ApiError.notFound('Your student profile was not found.');
  return student;
}

// The student's current advisor, or null when there is none or the account is not an active advisor.
async function loadAdvisor(student) {
  if (!student.advisor) return null;
  const advisor = await User.findOne({ _id: student.advisor, role: ROLES.ADVISOR, isActive: true })
    .select('_id fullName email')
    .lean();
  return advisor ?? null;
}

const changeDeadlineOf = (meeting) =>
  new Date(new Date(meeting.startAt).getTime() - ADVISOR_MEETING_RULES.changeCutoffHours * HOUR_MS);

// True while the student may still cancel or reschedule: the meeting is booked and starts at least 2 hours from now.
const canChange = (meeting, now) => meeting.status === BOOKED && now <= changeDeadlineOf(meeting);

const presentAdvisor = (advisor) =>
  advisor?.fullName ? { name: advisor.fullName, email: advisor.email ?? null } : null;

// The student's view of a meeting. The advisor's note after the meeting is for the advisor and is not shown here.
export function presentMeeting(meeting, now = new Date()) {
  const changeable = canChange(meeting, now);
  return {
    id: idOf(meeting._id),
    startAt: meeting.startAt,
    endAt: meeting.endAt,
    status: meeting.status,
    advisor: presentAdvisor(meeting.advisor),
    cancelledAt: meeting.cancelledAt ?? null,
    cancelReason: meeting.cancelReason ?? null,
    changeDeadline: meeting.status === BOOKED ? changeDeadlineOf(meeting) : null,
    canCancel: changeable,
    canReschedule: changeable,
    createdAt: meeting.createdAt ?? null,
  };
}

const withAdvisor = (query) => query.populate({ path: 'advisor', select: 'fullName email' }).lean();

// A meeting booked or moved to within the reminder window is reminded at once. Not awaited: a failed reminder never
// fails or delays the booking, and the hourly job retries it.
const remindIfDue = (meetingId, now) => {
  sendAdvisorMeetingReminder(meetingId, now).catch((error) => {
    console.error(`Reminder for advisor meeting ${meetingId} failed:`, error?.message);
  });
};

// The student's booked meeting that has not started yet, if any.
const findUpcoming = (student, now) =>
  withAdvisor(
    AdvisorMeeting.findOne({ student: student._id, status: BOOKED, startAt: { $gt: now } }),
  );

// GET /slots: the advisor's free times grouped by day, and whether the student may book now.
export async function getMySlots(user, now = new Date()) {
  const student = await loadStudent(user);
  const advisor = await loadAdvisor(student);
  const upcoming = await findUpcoming(student, now);
  const rules = {
    slotMinutes: ADVISOR_MEETING_RULES.slotMinutes,
    bookingWindowDays: ADVISOR_MEETING_RULES.bookingWindowDays,
    changeCutoffHours: ADVISOR_MEETING_RULES.changeCutoffHours,
  };
  const base = {
    ...rules,
    advisor: presentAdvisor(advisor),
    upcoming: upcoming ? presentMeeting(upcoming, now) : null,
  };
  if (!advisor) return { ...base, canBook: false, blockedReason: 'no_advisor', days: [] };

  const { free } = await freeSlotsOf(advisor._id, now);
  const days = [];
  for (const slot of free) {
    let day = days[days.length - 1];
    if (day?.date !== slot.date) {
      day = { date: slot.date, day: slot.day, slots: [] };
      days.push(day);
    }
    day.slots.push({ startAt: slot.startAt, endAt: slot.endAt, time: slot.time });
  }
  const blockedReason = upcoming ? 'has_upcoming' : null;
  return { ...base, canBook: !blockedReason, blockedReason, days };
}

// GET /: every meeting of the student, the latest start first.
export async function listMyMeetings(user, { page, limit }, now = new Date()) {
  const student = await loadStudent(user);
  const { items, meta } = await paginate(
    AdvisorMeeting,
    { student: student._id },
    {
      page,
      limit,
      sort: { startAt: -1, _id: -1 },
      populate: { path: 'advisor', select: 'fullName email' },
    },
  );
  return { items: items.map((meeting) => presentMeeting(meeting, now)), meta };
}

// POST /: books one free time with the student's current advisor.
export async function bookMeeting(user, { startAt }, now = new Date()) {
  const student = await loadStudent(user);
  const advisor = await loadAdvisor(student);
  if (!advisor)
    throw ApiError.conflict('You do not have an advisor yet, so there is no one to book with.');
  if (await findUpcoming(student, now)) {
    throw ApiError.conflict(
      'You already have an upcoming meeting. Cancel or reschedule it instead.',
    );
  }
  const slot = pickSlot(await freeSlotsOf(advisor._id, now), startAt);

  let meeting;
  try {
    meeting = await AdvisorMeeting.create({
      advisor: advisor._id,
      student: student._id,
      studentUser: user._id,
      startAt: slot.startAt,
      endAt: slot.endAt,
      status: BOOKED,
      history: [{ action: 'booked', by: user._id, at: now }],
    });
  } catch (error) {
    if (error?.code === 11000)
      throw ApiError.conflict('This time was just booked. Pick another time.');
    throw error;
  }
  const plain = typeof meeting.toObject === 'function' ? meeting.toObject() : meeting;
  remindIfDue(plain._id, now);
  return presentMeeting({ ...plain, advisor }, now);
}

// Loads one of the student's own meetings that may still be changed (booked, at least 2 hours away).
async function loadChangeable(user, id, now) {
  const student = await loadStudent(user);
  const meeting = await AdvisorMeeting.findOne({ _id: id, student: student._id }).lean();
  if (!meeting) throw ApiError.notFound('Meeting not found.');
  if (meeting.status !== BOOKED) throw ApiError.conflict('Only a booked meeting can be changed.');
  if (!canChange(meeting, now)) {
    throw ApiError.conflict(
      `You can cancel or reschedule only until ${ADVISOR_MEETING_RULES.changeCutoffHours} hours before the meeting.`,
    );
  }
  return meeting;
}

const changed = () =>
  ApiError.conflict('This meeting was changed meanwhile. Reload the page and try again.');

// POST /:id/cancel: frees the time, so anyone can book it again. The meeting stays in the history as cancelled.
export async function cancelMeeting(user, id, { reason } = {}, now = new Date()) {
  const meeting = await loadChangeable(user, id, now);
  const note = reason?.trim() || undefined;
  const updated = await withAdvisor(
    AdvisorMeeting.findOneAndUpdate(
      { _id: meeting._id, status: BOOKED, startAt: meeting.startAt },
      {
        $set: {
          status: CANCELLED,
          cancelledBy: user._id,
          cancelledAt: now,
          ...(note ? { cancelReason: note } : {}),
        },
        $push: {
          history: { action: 'cancelled', by: user._id, at: now, ...(note ? { note } : {}) },
        },
      },
      { new: true },
    ),
  );
  if (!updated) throw changed();
  return presentMeeting(updated, now);
}

// POST /:id/reschedule: moves the same meeting to another free time of the same advisor and frees the old time.
export async function rescheduleMeeting(user, id, { startAt }, now = new Date()) {
  const meeting = await loadChangeable(user, id, now);
  if (new Date(startAt).getTime() === new Date(meeting.startAt).getTime()) {
    throw ApiError.badRequest('Pick a different time from the one you have.');
  }
  const slot = pickSlot(await freeSlotsOf(meeting.advisor, now), startAt);

  let updated;
  try {
    updated = await withAdvisor(
      AdvisorMeeting.findOneAndUpdate(
        { _id: meeting._id, status: BOOKED, startAt: meeting.startAt },
        {
          $set: { startAt: slot.startAt, endAt: slot.endAt },
          $unset: { reminderSentAt: 1 },
          $push: {
            history: { action: 'rescheduled', by: user._id, at: now, from: meeting.startAt },
          },
        },
        { new: true, runValidators: true },
      ),
    );
  } catch (error) {
    if (error?.code === 11000)
      throw ApiError.conflict('This time was just booked. Pick another time.');
    throw error;
  }
  if (!updated) throw changed();
  remindIfDue(updated._id, now);
  return presentMeeting(updated, now);
}
