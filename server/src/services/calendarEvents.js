import { ApiError } from '../utils/ApiError.js';
import { UNIVERSITY_TIMEZONE } from '../config/constants.js';

// REQ-116: turns a processed schedule into recurring calendar events. Pure: no database, no provider calls.
// Input is the result of getMyProcessedScheduleForExport() (schedule.service.js): `term` and `days[].sessions`.
// Each event repeats weekly (every other week for a week A/B session) for the teaching period, in the university
// time zone, and names the course code and name, slot type, time, room and instructors when there are any.
// The shape (summary, description, location, start/end with timeZone, RFC 5545 recurrence) is what Google expects;
// another provider's adapter maps it to its own format.

const JS_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SLOT_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' };
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n) => String(n).padStart(2, '0');
const slotLabel = (type) => SLOT_LABELS[String(type ?? '').toLowerCase()] ?? String(type ?? 'Session');

/** The calendar date ("YYYY-MM-DD") of an instant in a time zone. */
export function localDateIn(instant, timeZone = UNIVERSITY_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// "YYYY-MM-DD" <-> a UTC midnight Date, so date arithmetic never depends on the server's own time zone.
const dateToUtc = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const utcToDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (date, days) => utcToDate(new Date(dateToUtc(date).getTime() + days * DAY_MS));

/**
 * The first date of a session: the first `day` on or after the first teaching day.
 * Week A sessions start in teaching week 1, week B sessions one week later (week 2).
 */
export function firstOccurrence(teachingStartDate, day, week = null) {
  const target = JS_DAYS.indexOf(day);
  if (target < 0) throw new Error(`Unknown day ${day}`);
  const current = dateToUtc(teachingStartDate).getUTCDay();
  const first = addDays(teachingStartDate, (target - current + 7) % 7);
  return week === 'B' ? addDays(first, 7) : first;
}

// Minutes the time zone is ahead of UTC at an instant (Cairo: 120 in winter, 180 in summer time).
function offsetMinutes(instant, timeZone) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(instant))
    .find((p) => p.type === 'timeZoneName').value; // "GMT+02:00" or "GMT"
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === '-' ? -minutes : minutes;
}

/** RFC 5545 UNTIL value (UTC, "YYYYMMDDTHHMMSSZ") for the end of a local date (23:59:59) in a time zone. */
export function untilUtc(lastDate, timeZone = UNIVERSITY_TIMEZONE) {
  const [y, m, d] = lastDate.split('-').map(Number);
  const asUtc = Date.UTC(y, m - 1, d, 23, 59, 59);
  const instant = new Date(asUtc - offsetMinutes(asUtc, timeZone) * 60 * 1000);
  return instant.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** The stable name of one session, so a later sync updates the same event: term:offering:slot:week. */
export const sessionKey = (termId, session) =>
  [termId, session.offeringId, session.slotId, session.week ?? 'weekly'].join(':');

const termLabel = (term) => [term.season, term.academicYear].filter(Boolean).join(' ');

function describe(session, term, timeZone) {
  const instructors = (session.instructors ?? []).map((n) => String(n).trim()).filter(Boolean);
  const repeat = session.week ? `every other week (week ${session.week})` : 'every week';
  const lines = [
    `Course: ${session.courseCode} ${session.courseName}`.trim(),
    `Slot type: ${slotLabel(session.type)}`,
    session.groupNumber ? `Group: ${session.groupNumber}` : null,
    `Time: ${session.day} ${session.startTime}-${session.endTime} (${timeZone}), ${repeat}`,
    session.room ? `Room: ${session.room}` : null,
    instructors.length ? `${instructors.length > 1 ? 'Instructors' : 'Instructor'}: ${instructors.join(', ')}` : null,
    termLabel(term) ? `Term: ${termLabel(term)}` : null,
    '',
    'Added by the GUC scheduling system. Sync again from My schedule after your schedule changes.',
  ];
  return lines.filter((l) => l !== null).join('\n');
}

/**
 * The events for a processed schedule.
 * Returns { events: [{ key, event }], skipped } where `skipped` counts sessions with no date inside the teaching period.
 */
export function buildCalendarEvents(schedule, { timeZone = UNIVERSITY_TIMEZONE } = {}) {
  const term = schedule?.term;
  if (!term?.teachingStart || !term?.teachingEnd) {
    throw ApiError.conflict('Your term has no teaching dates yet, so the schedule cannot be added to a calendar.');
  }
  const startDate = localDateIn(term.teachingStart, timeZone);
  const endDate = localDateIn(term.teachingEnd, timeZone);
  const until = untilUtc(endDate, timeZone);
  const sessions = (schedule.days ?? []).flatMap((d) => d.sessions ?? []);

  const events = [];
  let skipped = 0;
  for (const session of sessions) {
    const date = firstOccurrence(startDate, session.day, session.week);
    if (date > endDate) {
      skipped += 1;
      continue;
    }
    const weekNote = session.week ? ` (week ${session.week})` : '';
    events.push({
      key: sessionKey(term.id, session),
      event: {
        summary: `${session.courseCode} ${session.courseName} - ${slotLabel(session.type)}${weekNote}`.replace(
          /\s+/g,
          ' ',
        ),
        location: session.room ?? '',
        description: describe(session, term, timeZone),
        start: { dateTime: `${date}T${session.startTime}:00`, timeZone },
        end: { dateTime: `${date}T${session.endTime}:00`, timeZone },
        recurrence: [`RRULE:FREQ=WEEKLY;INTERVAL=${session.week ? 2 : 1};UNTIL=${until}`],
      },
    });
  }
  return { events, skipped };
}

/** The stable name of one final exam, so a later sync updates the same event: exam:term:offering. */
export const examKey = (termId, exam) => ['exam', termId, exam.offeringId].join(':');

/**
 * The events for a student's published final exams (getMyExams() in myExams.service.js): one single event per exam.
 * Exams with no time are skipped.
 */
export function buildExamEvents(myExams, { timeZone = UNIVERSITY_TIMEZONE } = {}) {
  if (!myExams?.published) return { events: [], skipped: 0 };
  const term = myExams.term ?? {};
  const events = [];
  let skipped = 0;
  for (const exam of myExams.exams ?? []) {
    if (!exam.date || !exam.startTime || !exam.endTime) {
      skipped += 1;
      continue;
    }
    const date = String(exam.date).slice(0, 10);
    const rooms = (exam.rooms ?? []).map((r) => r.name).join(', ');
    const lines = [
      `Final exam: ${exam.courseCode} ${exam.courseName}`.trim(),
      `Time: ${date} ${exam.startTime}-${exam.endTime} (${timeZone})`,
      rooms ? `Room: ${rooms}` : null,
      termLabel(term) ? `Term: ${termLabel(term)}` : null,
      '',
      'Added by the GUC scheduling system. Sync again from My exams after the exam timetable changes.',
    ];
    events.push({
      key: examKey(term.id, exam),
      event: {
        summary: `Final exam: ${exam.courseCode} ${exam.courseName}`.replace(/\s+/g, ' ').trim(),
        location: rooms,
        description: lines.filter((l) => l !== null).join('\n'),
        start: { dateTime: `${date}T${exam.startTime}:00`, timeZone },
        end: { dateTime: `${date}T${exam.endTime}:00`, timeZone },
      },
    });
  }
  return { events, skipped };
}
