import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import ReminderLog from '../src/models/ReminderLog.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { runAdvisingDeadlineReminders } from '../src/jobs/reminders.job.js';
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

beforeEach(() => {
  vi.clearAllMocks();
  ReminderLog.create.mockResolvedValue({});
  ReminderLog.deleteOne.mockResolvedValue({});
  notifyEvent.mockResolvedValue({ sent: 1 });
});

describe('REQ-121 advising deadline reminders', () => {
  it('notifies each assigned advisor and active coordinator once with their open-schedule count', async () => {
    Term.findOne.mockReturnValue(chain(term));
    AdvisingSchedule.find.mockReturnValue(
      chain([
        { student: 'student-1' },
        { student: 'student-2' },
        { student: 'student-3' },
      ]),
    );
    Student.find.mockReturnValue(
      chain([
        { _id: 'student-1', advisor: 'advisor-1' },
        { _id: 'student-2', advisor: 'advisor-1' },
      ]),
    );
    User.find.mockReturnValue(chain([{ _id: 'coordinator-1' }]));

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(AdvisingSchedule.find).toHaveBeenCalledWith({
      term: 'term-1',
      status: { $ne: 'processed' },
    });
    expect(ReminderLog.create).toHaveBeenCalledTimes(2);
    expect(notifyEvent).toHaveBeenCalledWith('advising.deadlineReminder', {
      users: ['advisor-1'],
      count: 2,
      deadline: '2026-12-01T10:00:00.000Z',
    });
    expect(notifyEvent).toHaveBeenCalledWith('advising.deadlineReminder', {
      users: ['coordinator-1'],
      count: 2,
      deadline: '2026-12-01T10:00:00.000Z',
    });
    expect(result).toEqual({ term: 'term-1', sent: 2 });
  });

  it('does not notify twice when a reminder log already exists', async () => {
    Term.findOne.mockReturnValue(chain(term));
    AdvisingSchedule.find.mockReturnValue(chain([{ student: 'student-1' }]));
    Student.find.mockReturnValue(chain([{ _id: 'student-1', advisor: 'advisor-1' }]));
    User.find.mockReturnValue(chain([]));
    ReminderLog.create.mockRejectedValue({ code: 11000 });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(notifyEvent).not.toHaveBeenCalled();
    expect(result).toEqual({ term: 'term-1', sent: 0 });
  });

  it('does not keep the reminder logged when delivery failed, so the next run retries', async () => {
    Term.findOne.mockReturnValue(chain(term));
    AdvisingSchedule.find.mockReturnValue(chain([{ student: 'student-1' }]));
    Student.find.mockReturnValue(chain([{ _id: 'student-1', advisor: 'advisor-1' }]));
    User.find.mockReturnValue(chain([]));
    notifyEvent.mockResolvedValue({ sent: 0 });

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(ReminderLog.deleteOne).toHaveBeenCalledWith({
      key: 'advising_deadline:term-1:advisor-1',
    });
    expect(result).toEqual({ term: 'term-1', sent: 0 });
  });

  it('keeps the reminder logged when delivery succeeded', async () => {
    Term.findOne.mockReturnValue(chain(term));
    AdvisingSchedule.find.mockReturnValue(chain([{ student: 'student-1' }]));
    Student.find.mockReturnValue(chain([{ _id: 'student-1', advisor: 'advisor-1' }]));
    User.find.mockReturnValue(chain([]));

    await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(ReminderLog.deleteOne).not.toHaveBeenCalled();
  });

  it('does not notify when every open schedule is unassigned', async () => {
    Term.findOne.mockReturnValue(chain(term));
    AdvisingSchedule.find.mockReturnValue(chain([{ student: 'student-1' }]));
    Student.find.mockReturnValue(chain([]));

    const result = await runAdvisingDeadlineReminders(new Date('2026-11-30T10:00:00.000Z'));

    expect(User.find).not.toHaveBeenCalled();
    expect(ReminderLog.create).not.toHaveBeenCalled();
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

    expect(AdvisingSchedule.find).not.toHaveBeenCalled();
    expect(result).toEqual({ term: null, sent: 0 });
  });
});
