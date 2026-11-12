import { UNIVERSITY_TIMEZONE } from '../config/constants.js';

// A date filter ("2026-11-03") means the university's calendar day, not the server's: Cairo is 2 hours ahead of UTC in
// winter and 3 in summer, so a request sent at 00:30 on 3 Nov is stored as 22:30 UTC on 2 Nov and must still count as 3 Nov.

const pad = (n) => String(n).padStart(2, '0');

// True when "YYYY-MM-DD" is a real calendar date (2026-02-30 is not).
export function isCalendarDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text));
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// Minutes the time zone is ahead of UTC at an instant (Cairo: 120 in winter, 180 in summer time).
function offsetMinutes(instant, timeZone) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(instant))
    .find((part) => part.type === 'timeZoneName').value; // "GMT+02:00" or "GMT"
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === '-' ? -minutes : minutes;
}

// The instant a local calendar day starts (its 00:00) in the time zone. The offset is read twice so the day a clock change
// happens is still right to within the hour it moves.
export function startOfLocalDay(date, timeZone = UNIVERSITY_TIMEZONE) {
  const [y, m, d] = date.split('-').map(Number);
  const asUtc = Date.UTC(y, m - 1, d);
  const guess = asUtc - offsetMinutes(asUtc, timeZone) * 60 * 1000;
  return new Date(asUtc - offsetMinutes(guess, timeZone) * 60 * 1000);
}

// The instant the next local day starts: use it as an exclusive end, so the whole last day is included.
export function startOfNextLocalDay(date, timeZone = UNIVERSITY_TIMEZONE) {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return startOfLocalDay(`${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`, timeZone);
}
