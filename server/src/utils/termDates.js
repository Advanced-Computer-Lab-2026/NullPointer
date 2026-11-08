// Note: client/src/utils/terms.js contains a copy of these rules; both must be changed together.
const FIELDS = [
  'termStart',
  'termEnd',
  'teachingStart',
  'teachingEnd',
  'advisingDeadline',
  'swapDeadline',
];

const toTime = (value) => {
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
};

// Returns [{ path, message }] for every broken rule; an empty array means the dates are consistent.
export function termDateIssues(values = {}) {
  const t = Object.fromEntries(FIELDS.map((field) => [field, toTime(values[field])]));
  const issues = [];
  const known = (a, b) => t[a] !== null && t[b] !== null;

  if (known('termEnd', 'termStart') && t.termEnd <= t.termStart) {
    issues.push({ path: 'termEnd', message: 'Term end must be after term start' });
  }
  if (known('teachingEnd', 'teachingStart') && t.teachingEnd <= t.teachingStart) {
    issues.push({ path: 'teachingEnd', message: 'Teaching end must be after teaching start' });
  }
  if (known('teachingStart', 'termStart') && t.teachingStart < t.termStart) {
    issues.push({
      path: 'teachingStart',
      message: 'Teaching must not start before the term starts',
    });
  }
  if (known('teachingEnd', 'termEnd') && t.teachingEnd > t.termEnd) {
    issues.push({ path: 'teachingEnd', message: 'Teaching must not end after the term ends' });
  }
  if (known('advisingDeadline', 'teachingEnd') && t.advisingDeadline > t.teachingEnd) {
    issues.push({
      path: 'advisingDeadline',
      message: 'The advising deadline must not be after teaching ends',
    });
  }
  if (known('swapDeadline', 'teachingEnd') && t.swapDeadline > t.teachingEnd) {
    issues.push({
      path: 'swapDeadline',
      message: 'The swap deadline must not be after teaching ends',
    });
  }

  return issues;
}
