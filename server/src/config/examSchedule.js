// Final exam schedule (Sprint 3) constants. Owner: Omar Elhousseiny.
// TODO: these belong in config/constants.js. They live here only until the Scrum Master moves them there (constants.js
// is a shared file we do not edit); import them from this file until then, never repeat the strings.
import { ADVISING_SCHEDULE_STATUS, TIME_REGEX } from './constants.js';

// A term's exam timetable is a draft until the Coordinator publishes it; students only see a published one.
export const EXAM_SCHEDULE_STATUS = Object.freeze({ DRAFT: 'draft', PUBLISHED: 'published' });
export const EXAM_SCHEDULE_STATUS_VALUES = Object.values(EXAM_SCHEDULE_STATUS);

// Every weekday an exam window can contain (timetable SLOT_DAYS stop at Thursday; exams can be on any day).
// Index = JavaScript getUTCDay() (0 = Sunday), so EXAM_WEEKDAYS[date.getUTCDay()] is the date's name.
export const EXAM_WEEKDAYS = Object.freeze([
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]);

// The settings the Coordinator starts from.
export const DEFAULT_EXCLUDED_WEEKDAYS = Object.freeze(['Friday']);
export const DEFAULT_EXAM_PERIODS = Object.freeze([
  Object.freeze({ startTime: '09:00', endTime: '11:00' }),
  Object.freeze({ startTime: '12:30', endTime: '14:30' }),
  Object.freeze({ startTime: '15:30', endTime: '17:30' }),
]);
export const EXAM_PERIOD_LIMITS = Object.freeze({ min: 1, max: 4 });
// The window (start to end, both included) is at most this many calendar days long.
export const MAX_EXAM_WINDOW_DAYS = 60;
export const MAX_EXCLUDED_DATES = 60;
export const EXAM_TIME_REGEX = TIME_REGEX;

// Advising schedules whose courses count. Drafts are not counted (reported as draftsSkipped).
export const COUNTED_ADVISING_STATUSES = Object.freeze([
  ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
  ADVISING_SCHEDULE_STATUS.PROCESSED,
]);

// What a pair of exams of one student costs the timetable (counted per student and pair).
//   clash: both at the same time; sameDay: same day, other period; backToBack: 1 calendar day apart;
//   twoDaysApart: 2 calendar days apart; further apart costs nothing. A seat over the capacity of a period costs
//   seatOverflowPerSeat.
export const EXAM_PENALTIES = Object.freeze({
  clash: 10000,
  sameDay: 16,
  backToBack: 4,
  twoDaysApart: 1,
  seatOverflowPerSeat: 1000,
});

// The kinds of student conflict the conflicts list can show (GET /api/exam-schedules/:id/conflicts?type=).
export const EXAM_CONFLICT_TYPES = Object.freeze({ CLASH: 'clash', SAME_DAY: 'sameDay', BACK_TO_BACK: 'backToBack' });
export const EXAM_CONFLICT_TYPE_VALUES = Object.values(EXAM_CONFLICT_TYPES);

// Exam rooms the timetable can use. When rooms are given, the seats of a period are the sum of their capacities
// (seatsPerPeriod is ignored) and every exam gets one or more rooms.
export const MAX_EXAM_ROOMS = 50;
export const EXAM_ROOM_NAME_MAX = 40;
export const EXAM_ROOM_CAPACITY_MAX = 2000;
