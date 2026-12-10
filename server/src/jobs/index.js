import { runAdvisingDeadlineReminders } from './reminders.job.js';
import { runProbationWarnings } from './probationWarning.job.js';
import { runAdvisorMeetingReminders } from './advisorMeetingReminders.job.js';

const JOB_INTERVAL_MS = 60 * 60 * 1000;

// Runs every registered background job once and returns their outcomes. One failing job does not stop the others;
// its outcome is { error } and the failure is logged.
export async function runJobs(now = new Date()) {
  return {
    advisingDeadlineReminders: await runOne(
      'advisingDeadlineReminders',
      runAdvisingDeadlineReminders,
      now,
    ),
    probationWarnings: await runOne('probationWarnings', runProbationWarnings, now),
    advisorMeetingReminders: await runOne(
      'advisorMeetingReminders',
      runAdvisorMeetingReminders,
      now,
    ),
  };
}

async function runOne(name, job, now) {
  try {
    return await job(now);
  } catch (error) {
    console.error(`Job ${name} failed:`, error);
    return { error: error?.message ?? String(error) };
  }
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
