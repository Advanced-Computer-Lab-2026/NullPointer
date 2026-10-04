import { TERM_SEASONS } from './constants';

export const TERM_FIELDS = [
  { name: 'academicYear', label: 'Academic year', hint: 'Consecutive years, e.g. 2026/2027' },
  { name: 'season', label: 'Season' },
  { name: 'termStart', label: 'Term start' },
  { name: 'termEnd', label: 'Term end' },
  { name: 'teachingStart', label: 'Teaching start' },
  { name: 'teachingEnd', label: 'Teaching end' },
  { name: 'advisingDeadline', label: 'Advising deadline' },
  { name: 'swapDeadline', label: 'Normal-student whole-schedule-swap deadline' },
];

// Start with empty fields so no unapproved dates are silently submitted.
export function emptyTermValues() {
  const values = {};
  for (const field of TERM_FIELDS) values[field.name] = '';
  return values;
}

// Reject impossible calendar dates that JavaScript would otherwise silently roll forward.
export function isValidTermTimestamp(value) {
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value);
  if (!dateParts || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  const year = Number(dateParts[1]);
  const month = Number(dateParts[2]);
  const day = Number(dateParts[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= monthDays[month - 1]
    && Number.isFinite(Date.parse(value));
}

// Validate selected inputs without adding ordering or future-only business rules.
export function validateTermPayload(payload, termId) {
  const errors = {};
  if (termId !== undefined && !/^[a-f\d]{24}$/i.test(termId)) {
    errors.termId = 'Enter a 24-character hexadecimal term ID.';
  }
  if (!Object.keys(payload).length) errors.form = 'Select at least one field to update.';
  for (const [name, value] of Object.entries(payload)) {
    if (!value) {
      errors[name] = 'This field is required.';
    } else if (name === 'academicYear') {
      const [start, end] = value.split('/');
      if (!/^\d{4}\/\d{4}$/.test(value) || Number(end) !== Number(start) + 1) {
        errors[name] = 'Use consecutive years in YYYY/YYYY format.';
      }
    } else if (name === 'season') {
      if (!TERM_SEASONS.includes(value)) errors[name] = 'Choose Winter, Spring or Summer.';
    } else if (!isValidTermTimestamp(value)) {
      errors[name] = 'Enter an ISO date and time with Z or an explicit +/-HH:mm offset.';
    }
  }
  return errors;
}
