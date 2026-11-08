// A current academic term so offering creation has a selectable term after normal seeding.
import Term from '../src/models/Term.js';

const term = {
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: new Date('2026-10-01T09:00:00+03:00'),
  termEnd: new Date('2027-01-31T17:00:00+03:00'),
  teachingStart: new Date('2026-10-04T09:00:00+03:00'),
  teachingEnd: new Date('2027-01-21T17:00:00+03:00'),
  advisingDeadline: new Date('2026-10-20T17:00:00+03:00'),
  swapDeadline: new Date('2026-11-15T17:00:00+03:00'),
};

// Create the fixture only when the same academic year and season are absent.
export default async function seed() {
  if (await Term.exists({ academicYear: term.academicYear, season: term.season })) return;
  await Term.create(term);
  console.log('  terms: 1 created');
}
