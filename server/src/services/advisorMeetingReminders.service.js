import {
  ADVISOR_MEETING_RULES,
  ADVISOR_MEETING_STATUS,
  APP_NAME,
  UNIVERSITY_TIMEZONE,
} from '../config/constants.js';
import AdvisorMeeting from '../models/AdvisorMeeting.js';
import { sendEmail } from '../utils/sendEmail.js';

// Advisor office hours: one reminder email to the student, about 24 hours before a booked meeting. A meeting is
// claimed (reminderSentAt) before its email is sent, so two runs never send twice; a failed email releases the claim
// and the next run tries again. A reschedule unsets reminderSentAt, so the new time gets its own reminder.

const HOUR_MS = 60 * 60 * 1000;
const { BOOKED } = ADVISOR_MEETING_STATUS;

const meetingTimeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: UNIVERSITY_TIMEZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// "Sunday 13 Dec 2026, 10:00", in the university's time zone.
export function formatMeetingTime(date) {
  const parts = Object.fromEntries(
    meetingTimeFormat.formatToParts(new Date(date)).map((part) => [part.type, part.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

// Pure: the email. It carries nothing of the advisor's note.
export function reminderEmail({ studentName, advisorName, startAt }) {
  const advisor = advisorName || 'your advisor';
  const when = formatMeetingTime(startAt);
  return {
    subject: `Reminder: meeting with ${advisor} on ${when}`,
    text: [
      `Dear ${studentName || 'student'},`,
      '',
      `This is a reminder of your meeting with ${advisor} on ${when} (Cairo time).`,
      `The meeting is ${ADVISOR_MEETING_RULES.slotMinutes} minutes long.`,
      '',
      `You can cancel or reschedule until ${ADVISOR_MEETING_RULES.changeCutoffHours} hours before it starts, from the "Advisor meetings" page.`,
      '',
      APP_NAME,
    ].join('\n'),
  };
}

// Returns 'sent', 'failed' or 'skipped' (another run took it, or it was cancelled or moved meanwhile).
async function remind(meeting, now) {
  // startAt is in the filter so a meeting rescheduled after it was read is not reminded of its old time.
  const claimed = await AdvisorMeeting.findOneAndUpdate(
    { _id: meeting._id, status: BOOKED, reminderSentAt: null, startAt: meeting.startAt },
    { $set: { reminderSentAt: now } },
  );
  if (!claimed) return 'skipped';

  try {
    await sendEmail({
      to: meeting.studentUser?.email,
      ...reminderEmail({
        studentName: meeting.studentUser?.fullName,
        advisorName: meeting.advisor?.fullName,
        startAt: meeting.startAt,
      }),
    });
  } catch (error) {
    // Only this run's claim is released.
    await AdvisorMeeting.updateOne(
      { _id: meeting._id, reminderSentAt: now },
      { $unset: { reminderSentAt: 1 } },
    );
    throw error;
  }
  // The advisor's reminder would be sent here, if it is decided that advisors get one.
  return 'sent';
}

// Sends every reminder that is due, or only the one of `meetingId` when given. Returns { found, sent, failed }.
export async function sendAdvisorMeetingReminders(now = new Date(), { meetingId } = {}) {
  const until = new Date(now.getTime() + ADVISOR_MEETING_RULES.reminderHoursBefore * HOUR_MS);
  const meetings = await AdvisorMeeting.find({
    ...(meetingId ? { _id: meetingId } : {}),
    status: BOOKED,
    reminderSentAt: null,
    startAt: { $gt: now, $lte: until },
  })
    .populate([
      { path: 'studentUser', select: 'fullName email' },
      { path: 'advisor', select: 'fullName' },
    ])
    .lean();

  const summary = { found: meetings.length, sent: 0, failed: 0 };
  for (const meeting of meetings) {
    try {
      const outcome = await remind(meeting, now);
      if (outcome === 'sent') summary.sent += 1;
    } catch (error) {
      summary.failed += 1;
      console.error(`Advisor meeting reminder for ${meeting._id} failed:`, error?.message);
    }
  }
  return summary;
}

// The reminder of one meeting, for a booking or reschedule that is already inside the reminder window. Same rules as
// the job; a meeting further away sends nothing. Without an id it does nothing, never "all meetings".
export async function sendAdvisorMeetingReminder(meetingId, now = new Date()) {
  if (!meetingId) return { found: 0, sent: 0, failed: 0 };
  return sendAdvisorMeetingReminders(now, { meetingId });
}
