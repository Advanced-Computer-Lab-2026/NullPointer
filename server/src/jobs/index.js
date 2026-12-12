import { runAdvisingDeadlineReminders } from './reminders.job.js';
import { runProbationWarnings } from './probationWarning.job.js';
import { runAdvisorMeetingReminders } from './advisorMeetingReminders.job.js';
import { runSwapMarketSweep } from '../services/swapMatching.service.js';
import { SWAP_MARKET } from '../config/constants.js';

const JOB_INTERVAL_MS = 60 * 60 * 1000;
// Sprint 3: the swap marketplace sweep runs more often than the hourly jobs (it expires matches and rematches).
const SWAP_SWEEP_INTERVAL_MS = SWAP_MARKET.SWEEP_MINUTES * 60 * 1000;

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
    swapMarketSweep: await runOne('swapMarketSweep', runSwapMarketSweep, now),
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
  const sweep = setInterval(runSwapSweep, SWAP_SWEEP_INTERVAL_MS);
  sweep.unref?.();
  return interval;
}

// One swap marketplace sweep between the hourly runs; a failure is logged and never stops the API.
function runSwapSweep() {
  runOne('swapMarketSweep', runSwapMarketSweep, new Date()).catch(logJobFailure);
}

// Starts one scheduled job run and keeps an operational failure out of the API request path.
function runScheduledJobs() {
  runJobs().catch(logJobFailure);
}

// Logs a startup job failure without stopping the API process.
function logJobFailure(error) {
  console.error('Background jobs failed:', error);
}
