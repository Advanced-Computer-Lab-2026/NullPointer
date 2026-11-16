import { latestEndedSemester, recordSemesterStanding } from '../services/probationStanding.service.js';

// REQ-118 (decision 18): once a semester has ended, its standings are counted and the probation warnings that are due
// are emailed. Runs with the other jobs every hour and once with `npm run jobs:run`. Counting is once per student and
// semester, so the job and the Administrator's trigger on the Terms page never count twice or email twice.
export async function runProbationWarnings(now = new Date()) {
  const term = await latestEndedSemester(now);
  if (!term) return { term: null, recorded: 0, warned: [], failed: [] };
  return recordSemesterStanding(term, now);
}
