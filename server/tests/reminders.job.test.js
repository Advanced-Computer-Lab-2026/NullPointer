import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import ReminderLog from '../src/models/ReminderLog.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { formatDeadline, runAdvisingDeadlineReminders } from '../src/jobs/reminders.job.js';
import { notifyEvent } from '../src/services/notification.service.js';

vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ReminderLog.js', () => ({ default: { create: vi.fn(), deleteOne: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));

const term = {
  _id: 'term-1',
  advisingDeadline: new Date('2026-12-01T10:00:00.000Z'),
};
const chain = (value) => ({
  sort: () => ({ lean: async () => value }),
  select: () => ({ lean: async () => value }),
});

// The job reads: the assigned students, their active advising-student accounts, the processed schedules of the term,
// then the active coordinators.
const DEADLINE_TEXT = '1 Dec 2026, 12:00'; // 10:00 UTC in Cairo time
const world = ({ students, activeUsers, processed = [], coordinators = [] }) => {
  Term.findOne.mockReturnValue(chain(term));
  Student.find.mockReturnValue(chain(students));
  User.find.mockImplementation((filter) =>
    chain(filter.role === 'coordinator' ? coordinators : activeUsers ?? students.map((s) => ({ _id: s.user }))),
  );
  AdvisingSchedule.find.mockReturnValue(chain(processed));
};
const one = [{ _id: 'student-1', advisor: 'advisor-1', user: 'user-1' }];

beforeEach(() => {
  vi.clearAllMocks();
  ReminderLog.create.mockResolvedValue({});
  ReminderLog.deleteOne.mockResolvedValue({});
  notifyEvent.mockResolvedValue({ sent: 1 });
});

describe('REQ-121 advising deadline reminders', () => {
  it('notifies each advisor and active coordinator once with their count of open students', async () => {
    world({
      students: [
        { _id: 'student-1', advisor: 'advisor-1', user: 'user-1' }, // draft
        { _id: 'student-2', advisor: 'advisor-1', user: 'user-2' }, // no schedule yet (Not Started)
        { _id: 'student-3', advisor: 'advisor-2', user: 'user-3' }, // processed
        { _id: 'student-4', advisor: 'advisor-2', user: 'user-4' }, // deactivated account
      ],
      activeUsers: [{ _id: 'user-1' }, { _id: 'user-2' }, { _id: 'user-3' }],
      processed: [{ student: 'student-3' }],
      coordinators: [{ _id: 'coordinator-1' }],
    });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(Student.find).toHaveBeenCalledWith({ advisor: { $ne: null } });
    expect(User.find).toHaveBeenCalledWith({
      _id: { $in: ['user-1', 'user-2', 'user-3', 'user-4'] },
      role: 'advising_student',
      isActive: true,
    });
    expect(AdvisingSchedule.find).toHaveBeenCalledWith({
      term: 'term-1',
      student: { $in: ['student-1', 'student-2', 'student-3'] },
      status: 'processed',
    });
    expect(ReminderLog.create).toHaveBeenCalledTimes(2);
    expect(notifyEvent).toHaveBeenCalledWith('advising.deadlineReminder', {
      users: ['advisor-1'],
      count: 2,
      deadline: DEADLINE_TEXT,
    });
    expect(notifyEvent).toHaveBeenCalledWith('advising.deadlineReminder', {
      users: ['coordinator-1'],
      count: 2,
      deadline: DEADLINE_TEXT,
    });
    expect(result).toEqual({ term: 'term-1', sent: 2 });
  });

  it('counts a student whose schedule was never started', async () => {
    world({ students: one });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(notifyEvent).toHaveBeenCalledWith('advising.deadlineReminder', {
      users: ['advisor-1'],
      count: 1,
      deadline: DEADLINE_TEXT,
    });
    expect(result).toEqual({ term: 'term-1', sent: 1 });
  });

  it('writes the deadline in Cairo time, never as a raw timestamp', () => {
    expect(formatDeadline('2026-11-22T21:59:00.000Z')).toBe('22 Nov 2026, 23:59');
  });

  it('does not notify twice when a reminder log already exists', async () => {
    world({ students: one });
    ReminderLog.create.mockRejectedValue({ code: 11000 });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(notifyEvent).not.toHaveBeenCalled();
    expect(result).toEqual({ term: 'term-1', sent: 0 });
  });

  it('does not keep the reminder logged when delivery failed, so the next run retries', async () => {
    world({ students: one });
    notifyEvent.mockResolvedValue({ sent: 0 });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(ReminderLog.deleteOne).toHaveBeenCalledWith({
      key: 'advising_deadline:term-1:advisor-1',
    });
    expect(result).toEqual({ term: 'term-1', sent: 0 });
  });

  it('keeps the reminder logged when delivery succeeded', async () => {
    world({ students: one });

    await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(ReminderLog.deleteOne).not.toHaveBeenCalled();
  });

  it('does not notify when no advising student has an advisor', async () => {
    world({ students: [] });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(User.find).not.toHaveBeenCalled();
    expect(ReminderLog.create).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
    expect(result).toEqual({ term: 'term-1', sent: 0 });
  });

  it('does not notify when every assigned schedule is processed', async () => {
    world({ students: one, processed: [{ student: 'student-1' }], coordinators: [{ _id: 'coordinator-1' }] });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(notifyEvent).not.toHaveBeenCalled();
    expect(result).toEqual({ term: 'term-1', sent: 0 });
  });

  it('only looks for a deadline inside the 7-day window', async () => {
    Term.findOne.mockReturnValue(chain(null));
    const now = new Date('2026-11-10T10:00:00.000Z');

    await runAdvisingDeadlineReminders(now);

    expect(Term.findOne).toHaveBeenCalledWith({
      advisingDeadline: { $gt: now, $lte: new Date('2026-11-17T10:00:00.000Z') },
    });
  });

  it('does nothing at or after the deadline', async () => {
    Term.findOne.mockReturnValue(chain(null));

    const result = await runAdvisingDeadlineReminders(new Date('2026-12-01T10:00:00.000Z'));

    expect(Student.find).not.toHaveBeenCalled();
    expect(result).toEqual({ term: null, sent: 0 });
  });
});
