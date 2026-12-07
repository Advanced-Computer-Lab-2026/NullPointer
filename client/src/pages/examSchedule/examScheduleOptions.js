import dayjs from 'dayjs';

// Client constants and helpers for the final exam timetable (Coordinator "Exam schedule", students "My exams").

export const SCHEDULE_STATUS = { DRAFT: 'draft', PUBLISHED: 'published' };

// Weekdays as the server stores them in excludedWeekdays: their English names. The list index is dayjs day()
// (0 = Sunday), so WEEKDAYS[day.day()] is a date's weekday.
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DEFAULT_DAYS_OFF = ['Friday'];
// A weekday from the server as its name (the server also accepts 0-6; anything unknown is dropped).
const weekdayName = (value) =>
  typeof value === 'number' ? WEEKDAYS[value] : WEEKDAYS.find((d) => d.toLowerCase() === String(value).toLowerCase());
export const normaliseWeekdays = (list) => (list ?? []).map(weekdayName).filter(Boolean);
export const sortWeekdays = (list) => [...list].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
export const MAX_PERIODS = 4;
export const DEFAULT_PERIODS = [{ startTime: '09:00', endTime: '11:00' }];
const NEXT_PERIOD = { startTime: '12:00', endTime: '14:00' };

// The three conflict types (GET /exam-schedules/:id/conflicts?type=) and the summary number of each.
export const CONFLICT_TYPES = [
  {
    value: 'clash',
    label: 'Clashes',
    summaryKey: 'clashes',
    help: 'Students with two exams at the same time',
  },
  { value: 'sameDay', label: 'Same day', summaryKey: 'sameDay', help: 'Students with two exams on one day' },
  {
    value: 'backToBack',
    label: 'Back to back',
    summaryKey: 'backToBack',
    help: 'Students with exams on consecutive days',
  },
];
// How many STUDENTS have this conflict (summary.studentsAffected), the same number the conflicts list shows. The plain
// summary numbers count pairs of exams (one student with three exams on a day is 3 pairs), so they are only a fallback
// for a timetable saved without studentsAffected.
export const conflictCount = (summary, type) =>
  summary?.studentsAffected?.[type.summaryKey] ?? summary?.[type.summaryKey] ?? 0;
export const DEFAULT_CONFLICT_TYPE = CONFLICT_TYPES[0].value;
export const conflictType = (value) =>
  CONFLICT_TYPES.find((type) => type.value === value) ?? CONFLICT_TYPES[0];
export const CONFLICTS_PAGE_SIZE = 10;

// An exam date is a calendar day (UTC midnight on the server). Only its YYYY-MM-DD part is read, so the day never
// shifts with the browser's time zone.
export const dayValue = (date) => (date ? String(date).slice(0, 10) : '');
const calendarDay = (date) => dayjs(dayValue(date));
export const formatExamDate = (date) => (date ? calendarDay(date).format('D MMM YYYY') : '-');
export const formatWeekday = (date) => (date ? calendarDay(date).format('dddd') : '');
export const formatShortDate = (date) => (date ? calendarDay(date).format('ddd D MMM') : '-');
export const formatTimeRange = (startTime, endTime) =>
  startTime && endTime ? `${startTime}–${endTime}` : startTime || '-';

// "Today", "Tomorrow", "In 5 days", "Done" (past), counted in calendar days.
export function daysUntil(date, today = dayjs()) {
  const diff = calendarDay(date).diff(today.startOf('day'), 'day');
  if (diff < 0) return 'Done';
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return `In ${diff} days`;
}

// The days of the window an exam can be on: from start to end, without the days off and the extra days off.
export function usableDays({ startDate, endDate, excludedWeekdays = [], excludedDates = [] } = {}) {
  const start = calendarDay(startDate);
  const end = calendarDay(endDate);
  if (!startDate || !endDate || !start.isValid() || !end.isValid() || end.isBefore(start)) return [];
  const skipped = new Set(excludedDates.map(dayValue));
  const daysOff = new Set(normaliseWeekdays(excludedWeekdays));
  const days = [];
  for (let day = start; !day.isAfter(end) && days.length < 400; day = day.add(1, 'day')) {
    const value = day.format('YYYY-MM-DD');
    if (!daysOff.has(WEEKDAYS[day.day()]) && !skipped.has(value)) days.push(value);
  }
  return days;
}

// The settings form, filled from the saved settings or from the server's defaults for the term.
export function initialForm(schedule, defaults) {
  const source = schedule?.settings ?? defaults ?? {};
  return {
    startDate: dayValue(source.startDate),
    endDate: dayValue(source.endDate),
    excludedWeekdays: Array.isArray(source.excludedWeekdays)
      ? sortWeekdays(normaliseWeekdays(source.excludedWeekdays))
      : DEFAULT_DAYS_OFF,
    excludedDates: (source.excludedDates ?? []).map(dayValue),
    periods: source.periods?.length
      ? source.periods.map(({ startTime, endTime }) => ({ startTime, endTime }))
      : DEFAULT_PERIODS,
    seatsPerPeriod: source.seatsPerPeriod == null ? '' : String(source.seatsPerPeriod),
    rooms: (source.rooms ?? []).map(({ name, capacity }) => ({ name, capacity: String(capacity) })),
  };
}

export const MAX_ROOMS = 50;
export const EMPTY_ROOM = { name: '', capacity: '' };
export const totalCapacity = (rooms = []) => rooms.reduce((sum, room) => sum + (Number(room.capacity) || 0), 0);
/** "H12, H13" or "-" (a student sees only the room names) */
export const roomNames = (rooms = []) => (rooms?.length ? rooms.map((room) => room.name).join(', ') : '-');
/** "H12 (40), H13 (5)" or "-" */
export const roomsText = (rooms = []) =>
  rooms.length ? rooms.map((room) => `${room.name} (${room.seats})`).join(', ') : '-';

export const nextPeriod = (periods) => {
  const last = periods.at(-1);
  if (!last?.endTime) return NEXT_PERIOD;
  const start = dayjs(`2000-01-01T${last.endTime}`).add(1, 'hour');
  if (!start.isValid() || start.date() !== 1) return NEXT_PERIOD;
  return { startTime: start.format('HH:mm'), endTime: start.add(2, 'hour').format('HH:mm') };
};

// Checks the form before it is sent. Returns { field: message } (empty when it is fine).
export function validateSettings(form) {
  const errors = {};
  if (!form.startDate) errors.startDate = 'Pick the first exam day.';
  if (!form.endDate) errors.endDate = 'Pick the last exam day.';
  if (form.startDate && form.endDate && form.endDate < form.startDate)
    errors.endDate = 'Pick a date on or after the start date.';
  if (!form.periods.length) errors.periods = 'Add at least one exam period.';
  else if (form.periods.some((p) => !p.startTime || !p.endTime || p.endTime <= p.startTime))
    errors.periods = 'Each period needs a start time before its end time.';
  const names = new Set();
  for (const room of form.rooms ?? []) {
    const name = room.name.trim().toLowerCase();
    const capacity = Number(room.capacity);
    if (!name) errors.rooms = 'Each room needs a name.';
    else if (names.has(name)) errors.rooms = 'Each room can be listed once.';
    else if (!Number.isInteger(capacity) || capacity < 1) errors.rooms = 'Each room needs a capacity above 0.';
    names.add(name);
  }
  if (!form.rooms?.length && form.seatsPerPeriod !== '') {
    const seats = Number(form.seatsPerPeriod);
    if (!Number.isInteger(seats) || seats < 1) errors.seatsPerPeriod = 'Enter a whole number above 0, or leave it empty.';
  }
  if (!errors.startDate && !errors.endDate && !usableDays(form).length)
    errors.endDate = 'Every day in this window is a day off. Pick more days.';
  return errors;
}

// The body of POST /exam-schedules/generate.
export const buildGeneratePayload = (termId, form) => ({
  term: termId,
  startDate: form.startDate,
  endDate: form.endDate,
  excludedWeekdays: sortWeekdays(form.excludedWeekdays),
  excludedDates: [...form.excludedDates].sort(),
  periods: form.periods.map(({ startTime, endTime }) => ({ startTime, endTime })),
  seatsPerPeriod: form.rooms?.length || form.seatsPerPeriod === '' ? null : Number(form.seatsPerPeriod),
  rooms: (form.rooms ?? []).map(({ name, capacity }) => ({ name: name.trim(), capacity: Number(capacity) })),
});

// Exams in timetable order (date, then period), each marked when it is the first of its day.
export function timetableRows(exams = []) {
  const sorted = [...exams].sort(
    (a, b) =>
      dayValue(a.date).localeCompare(dayValue(b.date)) ||
      (a.period ?? 0) - (b.period ?? 0) ||
      String(a.courseCode).localeCompare(String(b.courseCode)),
  );
  return sorted.map((exam, index) => ({
    ...exam,
    firstOfDay: index === 0 || dayValue(sorted[index - 1].date) !== dayValue(exam.date),
  }));
}

export const matchesSearch = (exam, q) => {
  const text = q.trim().toLowerCase();
  if (!text) return true;
  return `${exam.courseCode ?? ''} ${exam.courseName ?? ''}`.toLowerCase().includes(text);
};

export const termLabel = (term) => (term ? `${term.academicYear} ${term.season}` : '-');
export const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// One line for the page header: "Sun 10 Jan – Thu 21 Jan · 2 periods a day · 400 seats per period".
export function settingsSummary(settings) {
  if (!settings?.startDate) return '';
  const parts = [`${formatShortDate(settings.startDate)} – ${formatShortDate(settings.endDate)}`];
  const periods = settings.periods?.length ?? 0;
  parts.push(`${plural(periods, 'period', 'periods')} a day`);
  const seats = settings.rooms?.length ? totalCapacity(settings.rooms) : settings.seatsPerPeriod;
  if (settings.rooms?.length) parts.push(`${plural(settings.rooms.length, 'room', 'rooms')}, ${seats} seats`);
  else if (seats) parts.push(`${seats} seats per period`);
  return parts.join(' · ');
}
