import { describe, it, expect, vi, beforeEach } from 'vitest';
import Term from '../src/models/Term.js';
import { recordSemesterStanding } from '../src/services/probationStanding.service.js';
import { runAdvisingDeadlineReminders } from '../src/jobs/reminders.job.js';
import { runProbationWarnings } from '../src/jobs/probationWarning.job.js';
import { runJobs } from '../src/jobs/index.js';
import { runSwapMarketSweep } from '../src/services/swapMatching.service.js';

// REQ-118 (decision 18): the job counts the latest ended semester; jobs:run runs it with the REQ-121 reminders.

vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/services/probationStanding.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  recordSemesterStanding: vi.fn(),
}));
vi.mock('../src/jobs/reminders.job.js', () => ({ runAdvisingDeadlineReminders: vi.fn() }));
vi.mock('../src/jobs/advisorMeetingReminders.job.js', () => ({
  runAdvisorMeetingReminders: vi.fn(async () => ({ found: 0, sent: 0, failed: 0 })),
}));
vi.mock('../src/services/swapMatching.service.js', () => ({ runSwapMarketSweep: vi.fn() }));

const NOW = new Date('2026-06-20T10:00:00.000Z');
const spring = {
  _id: 'term-s26',
  season: 'Spring',
  academicYear: '2025/2026',
  termEnd: new Date('2026-06-10'),
};

let query;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  query = { sort: vi.fn(() => query), lean: vi.fn(async () => spring) };
  Term.findOne.mockReturnValue(query);
  recordSemesterStanding.mockResolvedValue({
    recorded: 3,
    warned: [{ studentId: '64-1001' }],
    failed: [],
  });
  runAdvisingDeadlineReminders.mockResolvedValue({ term: null, sent: 0 });
  runSwapMarketSweep.mockResolvedValue({ terms: 0, created: 0, completed: 0, closed: 0 });
});

describe('runProbationWarnings', () => {
  it('records the latest Winter or Spring semester that has ended', async () => {
    const result = await runProbationWarnings(NOW);
    expect(Term.findOne).toHaveBeenCalledWith({
      season: { $in: ['Winter', 'Spring'] },
      termEnd: { $lte: NOW },
    });
    expect(query.sort).toHaveBeenCalledWith({ termEnd: -1 });
    expect(recordSemesterStanding).toHaveBeenCalledWith(spring, NOW);
    expect(result.warned).toEqual([{ studentId: '64-1001' }]);
  });

  it('does nothing before any semester has ended', async () => {
    query.lean.mockResolvedValue(null);
    const result = await runProbationWarnings(NOW);
    expect(recordSemesterStanding).not.toHaveBeenCalled();
    expect(result).toEqual({ term: null, recorded: 0, warned: [], failed: [] });
  });
});

describe('runJobs', () => {
  it('runs the probation warnings with the advising deadline reminders', async () => {
    const outcomes = await runJobs(NOW);
    expect(runAdvisingDeadlineReminders).toHaveBeenCalledWith(NOW);
    expect(outcomes).toEqual({
      advisingDeadlineReminders: { term: null, sent: 0 },
      probationWarnings: { recorded: 3, warned: [{ studentId: '64-1001' }], failed: [] },
      advisorMeetingReminders: { found: 0, sent: 0, failed: 0 },
      swapMarketSweep: { terms: 0, created: 0, completed: 0, closed: 0 },
    });
    expect(runSwapMarketSweep).toHaveBeenCalledWith(NOW);
  });

  it('keeps running the other jobs when one fails, and reports the failure', async () => {
    runAdvisingDeadlineReminders.mockRejectedValue(new Error('db down'));
    const outcomes = await runJobs(NOW);
    expect(outcomes.advisingDeadlineReminders).toEqual({ error: 'db down' });
    expect(outcomes.probationWarnings.recorded).toBe(3);
    expect(console.error).toHaveBeenCalled();
  });
});
