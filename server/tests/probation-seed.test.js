import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';
import { advisingStudents } from '../seeds/eval/data.js';
import { recordsFor, summarize } from '../seeds/eval/records.js';
import { startingProbationCounter } from '../seeds/probationStart.js';
import seed, {
  PROBATION_LAST_SEMESTER_EMAILS,
  probationStartsByEmail,
} from '../seeds/10-probation-streaks.seed.js';
import { nextStanding, needsWarning } from '../src/services/probationStanding.service.js';

// REQ-118: the seeds give the advising students a starting probation counter, so one press of "Record standings" on
// the current term demonstrates the warning email (probation students), the reset (Tarek) and the inactive skip (Ziad).

vi.mock('../src/models/Student.js', async (importOriginal) => {
  const real = await importOriginal();
  real.default.updateOne = vi.fn();
  return real;
});
vi.mock('../src/models/User.js', async (importOriginal) => {
  const real = await importOriginal();
  real.default.findOne = vi.fn();
  return real;
});

const TERM = new mongoose.Types.ObjectId();

describe('startingProbationCounter', () => {
  it('starts a student on probation at 1, so the next semester on probation sends the warning', () => {
    const start = startingProbationCounter({ academicStanding: 'Probation' });
    expect(start).toEqual({
      probationStreak: 1,
      lastStandingTerm: null,
      probationWarningSentAt: null,
    });
    const next = nextStanding({ ...start, academicStanding: 'Probation' }, TERM);
    expect(next.probationStreak).toBe(2);
    expect(needsWarning(next)).toBe(true);
  });

  it('starts the reset demo at 1 in good standing, so the next semester takes it back to 0', () => {
    const start = startingProbationCounter({
      academicStanding: 'Good Academic Standing',
      probationLastSemester: true,
    });
    expect(start.probationStreak).toBe(1);
    expect(
      nextStanding({ ...start, academicStanding: 'Good Academic Standing' }, TERM).probationStreak,
    ).toBe(0);
  });

  it('starts everyone else at 0', () => {
    expect(
      startingProbationCounter({ academicStanding: 'Good Academic Standing' }).probationStreak,
    ).toBe(0);
  });

  it('gives values the Student schema accepts', async () => {
    const student = new Student({
      user: new mongoose.Types.ObjectId(),
      studentId: '64-10001',
      currentSemester: 5,
      ...startingProbationCounter({ academicStanding: 'Probation' }),
    });
    await expect(student.validate()).resolves.toBeUndefined();
  });
});

describe('evaluation seed (npm run seed:eval)', () => {
  // seeds/eval/steps.js stores `probationStreak ?? (probationLastSemester ? 1 : 0)` with last Winter as the last
  // semester counted, so starting the server (whose job records the latest finished semester) changes nothing.
  const LAST_WINTER = new mongoose.Types.ObjectId();
  const starts = advisingStudents.map((s) => ({
    ...s,
    ...summarize(s, recordsFor(s)),
    probationStreak: s.probationStreak ?? (s.probationLastSemester ? 1 : 0),
    lastStandingTerm: LAST_WINTER,
    probationWarningSentAt: null,
  }));
  const byKey = (key) => starts.find((s) => s.key === key);

  it('sends nothing when the job records last Winter again', () => {
    for (const s of starts) {
      const again = nextStanding(s, LAST_WINTER);
      expect(again.counted, s.key).toBe(true);
      expect(needsWarning(again), s.key).toBe(false);
    }
  });

  it('warns exactly one ACTIVE student when the current term is recorded: the real inbox', () => {
    const warned = starts.filter((s) => s.active && needsWarning(nextStanding(s, TERM)));
    expect(warned.map((s) => s.email)).toEqual(['khalid.khedr@student.guc.edu.eg']);
    expect(nextStanding(byKey('khalid'), TERM).probationStreak).toBe(2);
  });

  it('has an inactive student on probation (never emailed) and one reset demo in good standing', () => {
    expect(byKey('ziad')).toMatchObject({
      active: false,
      academicStanding: 'Probation',
      probationStreak: 1,
    });
    const reset = starts.filter((s) => s.probationLastSemester);
    expect(reset.map((s) => s.key)).toEqual(['farida']);
    expect(reset[0]).toMatchObject({
      active: true,
      academicStanding: 'Good Academic Standing',
      probationStreak: 1,
    });
    expect(nextStanding(reset[0], TERM).probationStreak).toBe(0);
  });
});

describe('dev seed (10-probation-streaks.seed.js)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    User.findOne.mockImplementation(({ email }) => ({
      select: () => ({ lean: async () => ({ _id: `user:${email}` }) }),
    }));
    Student.updateOne.mockResolvedValue({ modifiedCount: 1 });
  });

  it('starts the probation students (GPA 3.7 or higher) and the reset demo at 1', () => {
    const ones = probationStartsByEmail()
      .filter((s) => s.probationStreak === 1)
      .map((s) => s.email);
    expect(ones.sort()).toEqual(
      [
        'farida.samir@student.guc.edu.eg',
        'jana.osama@student.guc.edu.eg',
        'nour.ibrahim@student.guc.edu.eg',
        ...PROBATION_LAST_SEMESTER_EMAILS,
      ].sort(),
    );
    expect(probationStartsByEmail()).toHaveLength(10); // advising students only
  });

  it('touches only students whose counter was never used, so running it twice changes nothing', async () => {
    await seed();
    expect(Student.updateOne).toHaveBeenCalledTimes(4);
    for (const [filter, change] of Student.updateOne.mock.calls) {
      expect(filter).toMatchObject({
        probationStreak: { $in: [0, null] },
        lastStandingTerm: null,
        probationWarningSentAt: null,
      });
      expect(change).toEqual({ $set: { probationStreak: 1 } });
    }
  });

  it('requires a stored Probation standing, except for the reset demo', async () => {
    await seed();
    const filters = Student.updateOne.mock.calls.map(([filter]) => filter);
    const tarek = filters.find((f) => f.user === 'user:tarek.wael@student.guc.edu.eg');
    expect(tarek.academicStanding).toBeUndefined();
    const others = filters.filter((f) => f !== tarek);
    expect(others.every((f) => f.academicStanding === 'Probation')).toBe(true);
  });

  it('skips an account that does not exist', async () => {
    User.findOne.mockImplementation(() => ({ select: () => ({ lean: async () => null }) }));
    await seed();
    expect(Student.updateOne).not.toHaveBeenCalled();
  });
});
