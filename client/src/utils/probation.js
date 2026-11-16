import dayjs from 'dayjs';
import { PROBATION_SEMESTER_SEASONS } from './constants';

// REQ-118: texts for the probation counter, the warning email and the "record standings" trigger.

// How many semesters in a row the student ended on probation.
export function probationStreakText(streak) {
  if (!streak) return 'None';
  return `${streak} semester${streak === 1 ? '' : 's'} in a row`;
}

// Whether the warning email of the current streak went out.
export function probationWarningText(student) {
  if (student.probationWarningSentAt) {
    return `Sent ${dayjs(student.probationWarningSentAt).format('YYYY-MM-DD HH:mm')}`;
  }
  return student.probationStreak >= 2 ? 'Not sent yet' : 'Not due';
}

// Why the standings of this term cannot be recorded, or '' when they can.
export function standingsBlockedReason(term, now = new Date()) {
  if (!PROBATION_SEMESTER_SEASONS.includes(term.season)) {
    return 'Summer is not a semester, so it does not count towards probation.';
  }
  if (new Date(term.termStart) > now) {
    return 'You can record the standings once the semester has started.';
  }
  return '';
}
