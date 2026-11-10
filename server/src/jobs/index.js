import { runAdvisingDeadlineReminders } from './reminders.job.js';

const JOB_INTERVAL_MS = 60 * 60 * 1000;

// Runs every registered background job once and returns their outcomes.
export async function runJobs(now = new Date()) {
  return { advisingDeadlineReminders: await runAdvisingDeadlineReminders(now) };
}

// Starts the background work when the API starts; repeated invocations are safe because jobs deduplicate their work.
export function startJobs() {
  runScheduledJobs();
  const interval = setInterval(runScheduledJobs, JOB_INTERVAL_MS);
  interval.unref?.();
  return interval;
}

// Starts one scheduled job run and keeps an operational failure out of the API request path.
function runScheduledJobs() {
  runJobs().catch(logJobFailure);
}

// Logs a startup job failure without stopping the API process.
function logJobFailure(error) {
  console.error('Background jobs failed:', error);
}
