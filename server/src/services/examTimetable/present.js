import { dateKey, weekdayOf } from './examWindow.js';
import { roomsLabel } from './rooms.js';

// How an exam timetable is sent to the client (Sprint 3 final exam schedule). PURE. Owner: Omar Elhousseiny.

const toId = (value) => (value == null ? null : String(value?._id ?? value));
const iso = (value) => (value ? new Date(value).toISOString() : null);
const person = (user) => (user && user._id ? { name: user.fullName ?? null, email: user.email ?? null } : null);

// Exams in timetable order: date, then period, then course code.
export const byTimetableOrder = (a, b) =>
  dateKey(a.date).localeCompare(dateKey(b.date)) ||
  a.period - b.period ||
  String(a.courseCode).localeCompare(String(b.courseCode));

export const termView = (term) =>
  term
    ? {
        id: toId(term._id),
        academicYear: term.academicYear,
        season: term.season,
        teachingEnd: iso(term.teachingEnd),
        termEnd: iso(term.termEnd),
      }
    : null;

export const settingsView = (settings) => ({
  startDate: iso(settings.startDate),
  endDate: iso(settings.endDate),
  excludedWeekdays: [...(settings.excludedWeekdays ?? [])],
  excludedDates: (settings.excludedDates ?? []).map(iso),
  periods: (settings.periods ?? []).map(({ startTime, endTime }) => ({ startTime, endTime })),
  seatsPerPeriod: settings.seatsPerPeriod ?? null,
  rooms: (settings.rooms ?? []).map(({ name, capacity }) => ({ name, capacity })),
});

export const examView = (exam, periods) => ({
  id: toId(exam._id),
  offeringId: toId(exam.offering),
  courseCode: exam.courseCode,
  courseName: exam.courseName,
  date: iso(exam.date),
  period: exam.period,
  startTime: periods[exam.period]?.startTime ?? null,
  endTime: periods[exam.period]?.endTime ?? null,
  studentCount: exam.studentCount,
  locked: Boolean(exam.locked),
  rooms: (exam.rooms ?? []).map(({ name, seats }) => ({ name, seats })),
  unseated: exam.unseated ?? 0,
});

const SUMMARY_KEYS = [
  'studentsCounted',
  'normalStudents',
  'advisingStudents',
  'studentsWithoutSchedule',
  'draftsSkipped',
  'examCount',
  'clashes',
  'sameDay',
  'backToBack',
  'twoDaysApart',
  'seatOverflow',
  'score',
];

export function summaryView(summary = {}) {
  const view = Object.fromEntries(SUMMARY_KEYS.map((key) => [key, summary[key] ?? 0]));
  view.feasible = summary.feasible ?? true;
  const affected = summary.studentsAffected ?? {};
  view.studentsAffected = {
    clashes: affected.clashes ?? 0,
    sameDay: affected.sameDay ?? 0,
    backToBack: affected.backToBack ?? 0,
    twoDaysApart: affected.twoDaysApart ?? 0,
  };
  return view;
}

/**
 * The schedule as the API returns it. `fingerprint` is the current enrolment fingerprint (stale = it differs from the
 * one stored at generation); leave it out when unknown (stale is then false).
 */
export function scheduleView(doc, fingerprint) {
  const periods = doc.settings?.periods ?? [];
  return {
    id: toId(doc._id),
    term: toId(doc.term),
    status: doc.status,
    settings: settingsView(doc.settings ?? {}),
    exams: [...(doc.exams ?? [])].sort(byTimetableOrder).map((exam) => examView(exam, periods)),
    summary: summaryView(doc.summary),
    version: doc.version ?? 1,
    seed: doc.seed ?? null,
    generatedAt: iso(doc.generatedAt),
    generatedBy: person(doc.generatedBy),
    publishedAt: iso(doc.publishedAt),
    publishedBy: person(doc.publishedBy),
    updatedAt: iso(doc.updatedAt),
    stale: Boolean(fingerprint && doc.enrolmentHash && fingerprint !== doc.enrolmentHash),
  };
}

// CSV columns of GET /api/exam-schedules/:id/export (rows are examView objects in timetable order).
export const EXPORT_COLUMNS = [
  { header: 'Date', value: (row) => dateKey(row.date) },
  { header: 'Day', value: (row) => weekdayOf(row.date) },
  { header: 'Start', value: (row) => row.startTime },
  { header: 'End', value: (row) => row.endTime },
  { header: 'Course code', value: (row) => row.courseCode },
  { header: 'Course name', value: (row) => row.courseName },
  { header: 'Students', value: (row) => row.studentCount },
  { header: 'Rooms', value: (row) => roomsLabel(row.rooms) },
];

// exam-schedule-2026-2027-winter.csv
export const exportFileName = (term) =>
  `exam-schedule-${String(term?.academicYear ?? 'term').replace(/\//g, '-')}-${String(term?.season ?? '').toLowerCase()}.csv`;

// CSV of GET /api/exam-schedules/:id/conflicts/export: one row per student and conflict kind (rows from
// conflictRows() in examSchedule.service.js, already in report order).
const CONFLICT_LABELS = { clash: 'Clash', sameDay: 'Same day', backToBack: 'Back to back' };
const STUDENT_TYPE_LABELS = { normal_student: 'Student', advising_student: 'Advising student' };
const examLabel = (exam) => `${exam.courseCode} ${dateKey(exam.date)} ${exam.startTime ?? ''}`.trim();
export const CONFLICT_EXPORT_COLUMNS = [
  { header: 'Conflict', value: (row) => CONFLICT_LABELS[row.type] ?? row.type },
  { header: 'Student ID', value: (row) => row.studentId },
  { header: 'Student name', value: (row) => row.fullName },
  { header: 'Student type', value: (row) => STUDENT_TYPE_LABELS[row.studentType] ?? row.studentType },
  { header: 'Exams involved', value: (row) => row.exams.map(examLabel).join('; ') },
];

// exam-conflicts-2026-2027-winter.csv, or exam-conflicts-2026-2027-winter-sameDay.csv for one kind
export const conflictsFileName = (term, type) =>
  `exam-conflicts-${String(term?.academicYear ?? 'term').replace(/\//g, '-')}-${String(term?.season ?? '').toLowerCase()}${
    type ? `-${type}` : ''
  }.csv`;
