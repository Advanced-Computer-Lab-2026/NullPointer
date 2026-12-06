import { codeKey } from '../../utils/courseCode.js';
import { getCourseHours, sessionPlan } from '../../services/scheduleTemplateRules.js';
import { SLOT_TYPE_VALUES } from '../../config/constants.js';

// Small shared helpers of the schedule agent (extra feature). Pure: no database, no AI.

export const SLOT_TYPES = SLOT_TYPE_VALUES; // lecture, tutorial, lab

// The id of a document, a populated reference or a plain id, as a string.
export const idOf = (value) => String(value?._id ?? value ?? '');

// The comparison key of a course code ("CSEN 301" and "csen 301" are the same course).
export const keyOf = (code) => codeKey(code ?? '');

// "Lecture", "Tutorial", "Lab".
export const typeLabel = (type) =>
  type ? `${type.charAt(0).toUpperCase()}${type.slice(1)}` : 'Session';

// The sessions a course needs per type, from its catalogue hours: { lecture: { weekly, alternating }, ... }.
// The same rule the draft editor uses (2 hours = 1 weekly session, an odd hour = 1 session every other week).
// null when the catalogue hours are missing.
export const needsOf = (course) => sessionPlan(getCourseHours(course));

// True when two sessions overlap. Week A and week B sessions never meet, so they do not clash (same rule as the
// draft editor's week preview). Times are zero-padded "HH:mm", so text comparison is time comparison.
export function sessionsClash(a, b) {
  if (a.day !== b.day) return false;
  if (!(a.startTime < b.endTime && b.startTime < a.endTime)) return false;
  return !(a.week && b.week && a.week !== b.week);
}

// Minutes since midnight of "HH:mm".
export function toMinutes(time) {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
}

// "Lecture group 1, Sunday 08:30-10:30, room H20" (with "week A only" for an every-other-week session).
export function describeSession(session) {
  const week = session.week ? `, week ${session.week} only` : '';
  return `${typeLabel(session.type)} group ${session.groupNumber}, ${session.day} ${session.startTime}-${session.endTime}, room ${session.room}${week}`;
}

// The credit hours of a list of course codes, each course counted once.
export function hoursOf(codes, catalogue) {
  const seen = new Set();
  let total = 0;
  for (const code of codes) {
    const key = keyOf(code);
    if (seen.has(key)) continue;
    seen.add(key);
    total += catalogue.get(key)?.creditHours ?? 0;
  }
  return total;
}
