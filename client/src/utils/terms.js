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

// Show a stored instant in the browser's local calendar without dropping milliseconds.
export function toLocalTermDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (part, width = 2) => String(part).padStart(width, '0');
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

// Convert a local picker value to UTC, rejecting calendar rollover and missing DST times.
export function toIsoTermDate(value, originalValue) {
  if (!value) return '';
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
    value,
  );
  if (!parts) throw new Error('Choose a valid local date and time.');
  const [, year, month, day, hour, minute, second = '0', fraction = '0'] = parts;
  const expected = [
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(fraction.padEnd(3, '0')),
  ];
  if (originalValue) {
    const original = new Date(originalValue);
    const originalParts = [
      original.getFullYear(),
      original.getMonth(),
      original.getDate(),
      original.getHours(),
      original.getMinutes(),
      original.getSeconds(),
      original.getMilliseconds(),
    ];
    if (originalParts.every((part, index) => part === expected[index]))
      return original.toISOString();
  }
  const date = new Date(0);
  date.setFullYear(expected[0], expected[1], expected[2]);
  date.setHours(expected[3], expected[4], expected[5], expected[6]);
  const actual = [
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  ];
  if (actual.some((part, index) => part !== expected[index])) {
    throw new Error('This date and time does not exist in your timezone. Choose another time.');
  }
  return date.toISOString();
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
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= monthDays[month - 1] &&
    Number.isFinite(Date.parse(value))
  );
}

// Returns [{ path, message }] for every broken date-order rule.
export function termDateIssues(values = {}) {
  const time = (field) => Date.parse(values[field]);
  const known = (a, b) => Number.isFinite(time(a)) && Number.isFinite(time(b));
  const issues = [];
  if (known('termEnd', 'termStart') && time('termEnd') <= time('termStart')) {
    issues.push({ path: 'termEnd', message: 'Term end must be after term start' });
  }
  if (known('teachingEnd', 'teachingStart') && time('teachingEnd') <= time('teachingStart')) {
    issues.push({ path: 'teachingEnd', message: 'Teaching end must be after teaching start' });
  }
  if (known('teachingStart', 'termStart') && time('teachingStart') < time('termStart')) {
    issues.push({
      path: 'teachingStart',
      message: 'Teaching must not start before the term starts',
    });
  }
  if (known('teachingEnd', 'termEnd') && time('teachingEnd') > time('termEnd')) {
    issues.push({ path: 'teachingEnd', message: 'Teaching must not end after the term ends' });
  }
  if (known('advisingDeadline', 'teachingEnd') && time('advisingDeadline') > time('teachingEnd')) {
    issues.push({
      path: 'advisingDeadline',
      message: 'The advising deadline must not be after teaching ends',
    });
  }
  if (known('swapDeadline', 'teachingEnd') && time('swapDeadline') > time('teachingEnd')) {
    issues.push({
      path: 'swapDeadline',
      message: 'The swap deadline must not be after teaching ends',
    });
  }
  return issues;
}

// Validate selected inputs and date ordering without future-only business rules.
export function validateTermPayload(payload, termId, storedTerm) {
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
  if (!Object.keys(errors).length) {
    for (const issue of termDateIssues({ ...storedTerm, ...payload })) {
      if (!errors[issue.path]) errors[issue.path] = issue.message;
    }
  }
  return errors;
}
