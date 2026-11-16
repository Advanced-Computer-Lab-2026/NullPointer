import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReminderLog from '../src/models/ReminderLog.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { sendEmail } from '../src/utils/sendEmail.js';
import { ACADEMIC_STANDING, APP_NAME, ROLES } from '../src/config/constants.js';
import {
  NOT_A_SEMESTER,
  NOT_STARTED,
  needsWarning,
  nextStanding,
  recordSemesterStanding,
  warningEmail,
} from '../src/services/probationStanding.service.js';
import { chain } from './helpers/graduationPlan.fixtures.js';

// REQ-118: the probation counter and the warning email. The models and the mailer are mocked; a small in-memory
// store stands in for the students, so a second run sees what the first one saved.

vi.mock('../src/models/ReminderLog.js', () => ({ default: { create: vi.fn(), deleteOne: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/utils/sendEmail.js', () => ({ sendEmail: vi.fn() }));

const NOW = new Date('2026-06-20T10:00:00.000Z');
const PREVIOUS = { _id: 'term-w26', season: 'Winter', academicYear: '2025/2026', termStart: new Date('2025-09-20'), termEnd: new Date('2026-01-25') };
const SPRING = { _id: 'term-s26', season: 'Spring', academicYear: '2025/2026', termStart: new Date('2026-02-08'), termEnd: new Date('2026-06-10') };
const LATER = { _id: 'term-w27', season: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-19'), termEnd: new Date('2027-01-24') };
const SUMMER = { _id: 'term-su26', season: 'Summer', academicYear: '2025/2026', termStart: new Date('2026-06-20'), termEnd: new Date('2026-08-20') };

let users;
let students;
let logs;

const user = (n, extra = {}) => ({ _id: `u${n}`, fullName: `Student ${n}`, email: `s${n}@student.guc.edu.eg`, ...extra });
const student = (n, extra = {}) => ({
  _id: `st${n}`,
  user: `u${n}`,
  studentId: `64-100${n}`,
  academicStanding: ACADEMIC_STANDING.GOOD,
  probationStreak: 0,
  lastStandingTerm: null,
  probationWarningSentAt: null,
  ...extra,
});
const stored = (n) => students.find((s) => s._id === `st${n}`);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  users = [];
  students = [];
  logs = new Set();
  User.find.mockImplementation(() => chain(users));
  Student.find.mockImplementation((filter) =>
    chain(students.filter((s) => filter.user.$in.includes(s.user)).map((s) => ({ ...s }))),
  );
  // Like MongoDB: the update applies only when the filter still matches the stored student.
  Student.updateOne.mockImplementation(async (filter, change) => {
    const target = students.find((s) => s._id === filter._id);
    if (!target) return { matchedCount: 0 };
    if ('lastStandingTerm' in filter && (target.lastStandingTerm ?? null) !== filter.lastStandingTerm) {
      return { matchedCount: 0 };
    }
    Object.assign(target, change.$set);
    return { matchedCount: 1 };
  });
  Term.find.mockImplementation((filter) =>
    chain([PREVIOUS, SPRING, LATER].filter((t) => filter._id.$in.includes(t._id))),
  );
  ReminderLog.create.mockImplementation(async (doc) => {
    if (logs.has(doc.key)) throw Object.assign(new Error('E11000'), { code: 11000 });
    logs.add(doc.key);
    return doc;
  });
  ReminderLog.deleteOne.mockImplementation(async ({ key }) => {
    logs.delete(key);
    return { deletedCount: 1 };
  });
  sendEmail.mockResolvedValue({ messageId: 'm1' });
});

describe('nextStanding (the counter rule)', () => {
  it('adds one for a semester on probation', () => {
    expect(nextStanding(student(1, { academicStanding: 'Probation', probationStreak: 1 }), 'term-s26')).toEqual({
      counted: false,
      onProbation: true,
      probationStreak: 2,
      probationWarningSentAt: null,
    });
  });

  it('resets to 0 for a semester in good standing, and clears the warning so a later streak warns again', () => {
    const sentAt = new Date('2026-01-30');
    expect(nextStanding(student(1, { probationStreak: 3, probationWarningSentAt: sentAt }), 'term-s26')).toMatchObject({
      counted: false,
      onProbation: false,
      probationStreak: 0,
      probationWarningSentAt: null,
    });
  });

  it('keeps the warning date while the streak goes on', () => {
    const sentAt = new Date('2026-01-30');
    const next = nextStanding(student(1, { academicStanding: 'Probation', probationStreak: 2, probationWarningSentAt: sentAt }), 'term-s26');
    expect(next).toMatchObject({ probationStreak: 3, probationWarningSentAt: sentAt });
    expect(needsWarning(next)).toBe(false);
  });

  it('changes nothing for a semester that was already counted', () => {
    const next = nextStanding(student(1, { academicStanding: 'Probation', probationStreak: 2, lastStandingTerm: 'term-s26' }), 'term-s26');
    expect(next).toMatchObject({ counted: true, probationStreak: 2 });
  });

  it('is due at two semesters in a row, not at one, and only once per streak', () => {
    expect(needsWarning({ probationStreak: 1, probationWarningSentAt: null })).toBe(false);
    expect(needsWarning({ probationStreak: 2, probationWarningSentAt: null })).toBe(true);
    expect(needsWarning({ probationStreak: 2, probationWarningSentAt: new Date() })).toBe(false);
  });
});

describe('warningEmail', () => {
  it('says the student was on probation for two semesters in a row and may be exposed to termination', () => {
    const email = warningEmail({ fullName: 'Layla Samir', term: SPRING, streak: 2 });
    expect(email.subject).toBe('Academic probation warning');
    expect(email.text).toContain('Dear Layla Samir,');
    expect(email.text).toContain('on academic probation for 2 consecutive semesters, the latest being Spring 2025/2026');
    expect(email.text).toContain(
      'If you do not leave probation in the following semester, you may be exposed to termination from the university.',
    );
    expect(email.text).toContain(APP_NAME);
    expect(email.text).not.toContain('University Scheduling System');
  });
});

describe('recordSemesterStanding', () => {
  it('counts only active advising students', async () => {
    await recordSemesterStanding(SPRING, NOW);
    expect(User.find).toHaveBeenCalledWith({ role: ROLES.ADVISING_STUDENT, isActive: true });
  });

  it('sends the warning to the GUC email at the second consecutive probation semester', async () => {
    users = [user(1)];
    students = [student(1, { academicStanding: 'Probation', probationStreak: 1, lastStandingTerm: 'term-w26' })];

    const result = await recordSemesterStanding(SPRING, NOW);

    expect(stored(1)).toMatchObject({ probationStreak: 2, lastStandingTerm: 'term-s26', probationWarningSentAt: NOW });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith({
      to: 's1@student.guc.edu.eg',
      subject: 'Academic probation warning',
      text: expect.stringContaining('may be exposed to termination from the university'),
    });
    expect(ReminderLog.create).toHaveBeenCalledWith({
      kind: 'probation_warning',
      user: 'u1',
      term: 'term-s26',
      key: 'probation_warning:u1:term-s26',
      sentAt: NOW,
    });
    expect(result).toMatchObject({
      term: { id: 'term-s26', label: 'Spring 2025/2026' },
      recorded: 1,
      onProbation: 1,
      reset: 0,
      alreadyRecorded: 0,
      warned: [{ studentId: '64-1001', email: 's1@student.guc.edu.eg' }],
      failed: [],
    });
  });

  it('sends nothing after the first probation semester', async () => {
    users = [user(1)];
    students = [student(1, { academicStanding: 'Probation' })];
    const result = await recordSemesterStanding(SPRING, NOW);
    expect(stored(1).probationStreak).toBe(1);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(result.warned).toEqual([]);
  });

  it('resets the counter of a student who left probation, and sends nothing', async () => {
    users = [user(1)];
    students = [student(1, { probationStreak: 1, lastStandingTerm: 'term-w26' })];
    const result = await recordSemesterStanding(SPRING, NOW);
    expect(stored(1)).toMatchObject({ probationStreak: 0, probationWarningSentAt: null });
    expect(result).toMatchObject({ recorded: 1, onProbation: 0, reset: 1 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends nothing more at the third semester in a row: the warning is once per streak', async () => {
    users = [user(1)];
    students = [
      student(1, { academicStanding: 'Probation', probationStreak: 2, lastStandingTerm: 'term-w26', probationWarningSentAt: new Date('2026-01-30') }),
    ];
    await recordSemesterStanding(SPRING, NOW);
    expect(stored(1).probationStreak).toBe(3);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('is safe to run twice: the semester is counted once and the email sent once', async () => {
    users = [user(1)];
    students = [student(1, { academicStanding: 'Probation', probationStreak: 1, lastStandingTerm: 'term-w26' })];

    await recordSemesterStanding(SPRING, NOW);
    const again = await recordSemesterStanding(SPRING, NOW);

    expect(stored(1).probationStreak).toBe(2);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(again).toMatchObject({ recorded: 0, alreadyRecorded: 1, warned: [] });
  });

  it('does not record the email when it fails, and sends it on the next run', async () => {
    users = [user(1)];
    students = [student(1, { academicStanding: 'Probation', probationStreak: 1, lastStandingTerm: 'term-w26' })];
    sendEmail.mockRejectedValueOnce(new Error('SMTP down'));

    const first = await recordSemesterStanding(SPRING, NOW);
    expect(first.failed).toEqual([{ studentId: '64-1001', email: 's1@student.guc.edu.eg' }]);
    expect(first.warned).toEqual([]);
    expect(stored(1)).toMatchObject({ probationStreak: 2, probationWarningSentAt: null });
    expect(logs.size).toBe(0);

    const second = await recordSemesterStanding(SPRING, NOW);
    expect(second.warned).toHaveLength(1);
    expect(stored(1).probationStreak).toBe(2); // not counted twice
    expect(stored(1).probationWarningSentAt).toEqual(NOW);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('does not send again when an earlier run sent the email but stopped before saving the date', async () => {
    users = [user(1)];
    students = [student(1, { academicStanding: 'Probation', probationStreak: 2, lastStandingTerm: 'term-s26' })];
    logs.add('probation_warning:u1:term-s26');

    const result = await recordSemesterStanding(SPRING, NOW);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(stored(1).probationWarningSentAt).toEqual(NOW);
    expect(result.warned).toEqual([]);
  });

  it('skips a student another run counted a moment ago', async () => {
    users = [user(1)];
    students = [student(1, { academicStanding: 'Probation', probationStreak: 1, lastStandingTerm: 'term-w26' })];
    const readBefore = { ...stored(1) }; // what this run read, before the other run saved
    Student.find.mockImplementation(() => chain([readBefore]));
    stored(1).lastStandingTerm = 'term-s26'; // the other run saved first (and sends the email itself)
    stored(1).probationStreak = 2;

    const result = await recordSemesterStanding(SPRING, NOW);
    expect(result).toMatchObject({ recorded: 0, alreadyRecorded: 1 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does not count an older semester for a student already counted at a later one', async () => {
    users = [user(1)];
    students = [student(1, { academicStanding: 'Probation', probationStreak: 1, lastStandingTerm: 'term-w27' })];
    const result = await recordSemesterStanding(SPRING, new Date('2027-02-01'));
    expect(stored(1)).toMatchObject({ probationStreak: 1, lastStandingTerm: 'term-w27' });
    expect(result).toMatchObject({ recorded: 0, alreadyRecorded: 1 });
  });

  it('counts each student on their own', async () => {
    users = [user(1), user(2), user(3)];
    students = [
      student(1, { academicStanding: 'Probation', probationStreak: 1, lastStandingTerm: 'term-w26' }),
      student(2, { academicStanding: 'Probation' }),
      student(3),
    ];
    const result = await recordSemesterStanding(SPRING, NOW);
    expect(students.map((s) => s.probationStreak)).toEqual([2, 1, 0]);
    expect(result).toMatchObject({ recorded: 3, onProbation: 2, reset: 0 });
    expect(result.warned.map((w) => w.studentId)).toEqual(['64-1001']);
  });

  it('refuses a Summer term: it is not a semester', async () => {
    await expect(recordSemesterStanding(SUMMER, new Date('2026-07-01'))).rejects.toMatchObject({
      statusCode: 400,
      message: NOT_A_SEMESTER,
    });
    expect(User.find).not.toHaveBeenCalled();
  });

  it('refuses a semester that has not started', async () => {
    await expect(recordSemesterStanding(LATER, NOW)).rejects.toMatchObject({ statusCode: 409, message: NOT_STARTED });
    expect(User.find).not.toHaveBeenCalled();
  });

  it('reads no students when there is no active advising student', async () => {
    const result = await recordSemesterStanding(SPRING, NOW);
    expect(Student.find).not.toHaveBeenCalled();
    expect(result).toMatchObject({ recorded: 0, warned: [] });
  });
});
