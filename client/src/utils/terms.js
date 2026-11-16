import { TERM_SEASONS } from './constants';

export const TERM_FIELDS = [
  {
    name: 'academicYear',
    label: 'Academic year',
    hint: 'Use consecutive years, for example 2026/2027.',
  },
  { name: 'season', label: 'Season' },
  { name: 'termStart', label: 'Term start' },
  { name: 'termEnd', label: 'Term end' },
  { name: 'teachingStart', label: 'Teaching start' },
  { name: 'teachingEnd', label: 'Teaching end' },
  { name: 'advisingDeadline', label: 'Advising deadline' },
  { name: 'swapDeadline', label: 'Whole-schedule swap deadline' },
];

export const TERM_DATE_FIELDS = TERM_FIELDS.filter(
  ({ name }) => !['academicYear', 'season'].includes(name),
);

export function emptyTermValues() {
  return TERM_FIELDS.reduce((values, { name }) => ({ ...values, [name]: '' }), {});
}

export function emptyTermTimes() {
  return TERM_DATE_FIELDS.reduce((values, { name }) => ({ ...values, [name]: '' }), {});
}

const pad = (value) => String(value).padStart(2, '0');

// The UI collects a familiar calendar date and minute-precise time; the API still receives an ISO instant.
export function toTermDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function toTermTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toTermPickerDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toIsoTermDate(dateValue, timeValue) {
  const parts = /^(?:(\d{2})\/(\d{2})\/(\d{4})|(\d{4})-(\d{2})-(\d{2}))$/.exec(dateValue);
  if (!parts || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeValue)) return '';
  const [, displayDay, displayMonth, displayYear, pickerYear, pickerMonth, pickerDay] = parts;
  const [day, month, year] = displayDay
    ? [displayDay, displayMonth, displayYear]
    : [pickerDay, pickerMonth, pickerYear];
  const [hour, minute] = timeValue.split(':');
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  )
    return '';
  return date.toISOString();
}

// Returns [{ path, message }] for every broken date-order rule (the server checks the same rules).
export function termDateIssues(values = {}) {
  const time = (field) => Date.parse(values[field]);
  const known = (a, b) => Number.isFinite(time(a)) && Number.isFinite(time(b));
  const issues = [];
  if (known('termEnd', 'termStart') && time('termEnd') <= time('termStart')) {
    issues.push({ path: 'termEnd', message: 'Term end must be after term start.' });
  }
  if (known('teachingEnd', 'teachingStart') && time('teachingEnd') <= time('teachingStart')) {
    issues.push({ path: 'teachingEnd', message: 'Teaching end must be after teaching start.' });
  }
  if (known('teachingStart', 'termStart') && time('teachingStart') < time('termStart')) {
    issues.push({ path: 'teachingStart', message: 'Teaching cannot start before the term starts.' });
  }
  if (known('teachingEnd', 'termEnd') && time('teachingEnd') > time('termEnd')) {
    issues.push({ path: 'teachingEnd', message: 'Teaching cannot end after the term ends.' });
  }
  if (known('advisingDeadline', 'teachingEnd') && time('advisingDeadline') > time('teachingEnd')) {
    issues.push({ path: 'advisingDeadline', message: 'The advising deadline cannot be after teaching ends.' });
  }
  if (known('swapDeadline', 'teachingEnd') && time('swapDeadline') > time('teachingEnd')) {
    issues.push({ path: 'swapDeadline', message: 'The swap deadline cannot be after teaching ends.' });
  }
  return issues;
}

export function validateTermPayload(payload) {
  const errors = {};
  for (const field of TERM_FIELDS) {
    if (!payload[field.name]) errors[field.name] = 'This field is required.';
  }
  if (payload.academicYear && !/^\d{4}\/\d{4}$/.test(payload.academicYear)) {
    errors.academicYear = 'Use consecutive years in YYYY/YYYY format.';
  } else if (payload.academicYear) {
    const [start, end] = payload.academicYear.split('/').map(Number);
    if (end !== start + 1) errors.academicYear = 'Use consecutive years in YYYY/YYYY format.';
  }
  if (payload.season && !TERM_SEASONS.includes(payload.season)) {
    errors.season = 'Choose Winter, Spring or Summer.';
  }
  for (const issue of termDateIssues(payload)) {
    if (!errors[issue.path]) errors[issue.path] = issue.message;
  }
  return errors;
}
