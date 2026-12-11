// REQ-116: plain-language text for the Google Calendar dialog on My schedule.

/** "1 class", "3 classes", "2 events". */
export const plural = (n, word) => `${n} ${n === 1 ? word : `${word}${/s$/.test(word) ? 'es' : 's'}`}`;

/** The success message after a sync, from the server's counts. */
export function syncMessage({ total, created, updated, deleted, exams = 0 }) {
  const parts = [`${created} added`, `${updated} updated`];
  if (deleted) parts.push(`${deleted} removed`);
  const classes = total - exams;
  const what = [classes ? plural(classes, 'class') : null, exams ? plural(exams, 'exam') : null].filter(Boolean);
  return `Your schedule is in Google Calendar: ${what.join(' and ') || plural(0, 'class')} (${parts.join(', ')}).`;
}
