import { describe, it, expect, vi, beforeEach } from 'vitest';
import AdvisorMeeting from '../src/models/AdvisorMeeting.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { runAdvisorMeetingReminders } from '../src/jobs/advisorMeetingReminders.job.js';
import { NOTIFICATION_EVENTS } from '../src/config/notificationEvents.js';
import {
  formatMeetingTime,
  sendAdvisorMeetingReminder,
  sendAdvisorMeetingReminders,
} from '../src/services/advisorMeetingReminders.service.js';

// The in-app reminder to the student and the advisor about 24 hours before a booked advisor meeting.
vi.mock('../src/models/AdvisorMeeting.js', () => ({
  default: { find: vi.fn(), findOneAndUpdate: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));

const NOW = new Date('2026-12-12T08:00:00Z');
const meeting = (id = 'm1') => ({
  _id: id,
  startAt: new Date('2026-12-13T08:00:00Z'), // Sunday 10:00 in Cairo
  studentUser: { _id: 'student-user', fullName: 'Ahmed Hassan' },
  advisor: { _id: 'advisor-user', fullName: 'Hana Adel' },
  note: 'private note',
});

const dueAre = (meetings) => {
  const query = { populate: () => query, lean: async () => meetings };
  AdvisorMeeting.find.mockReturnValue(query);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  AdvisorMeeting.findOneAndUpdate.mockResolvedValue({});
  notifyEvent.mockResolvedValue({ sent: 1 });
});

describe('the reminder notification', () => {
  it('says the date and time in Cairo time', () => {
    expect(formatMeetingTime('2026-12-13T08:00:00Z')).toBe('Sunday 13 Dec 2026, 10:00');
  });

  it('is meant for advising students and advisors', () => {
    const event = NOTIFICATION_EVENTS['advisorMeeting.reminder'];
    expect(event.audience).toEqual(['advising_student', 'advisor']);
    expect(event.message({ withName: 'Hana Adel', when: 'Sunday 13 Dec 2026, 10:00' })).toBe(
      'Your meeting with Hana Adel is on Sunday 13 Dec 2026, 10:00 (Cairo time).',
    );
  });
});

describe('sendAdvisorMeetingReminders', () => {
  it('looks for booked, unreminded meetings in the next 24 hours', async () => {
    dueAre([]);
    await expect(sendAdvisorMeetingReminders(NOW)).resolves.toEqual({
      found: 0,
      sent: 0,
      failed: 0,
    });
    expect(AdvisorMeeting.find).toHaveBeenCalledWith({
      status: 'booked',
      reminderSentAt: null,
      startAt: { $gt: NOW, $lte: new Date('2026-12-13T08:00:00Z') },
    });
  });

  it('claims a meeting, then notifies the student and the advisor without the note', async () => {
    dueAre([meeting()]);
    const result = await sendAdvisorMeetingReminders(NOW);

    expect(result).toEqual({ found: 1, sent: 1, failed: 0 });
    expect(AdvisorMeeting.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'm1', status: 'booked', reminderSentAt: null, startAt: meeting().startAt },
      { $set: { reminderSentAt: NOW } },
    );
    expect(AdvisorMeeting.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      notifyEvent.mock.invocationCallOrder[0],
    );
    expect(notifyEvent.mock.calls).toEqual([
      [
        'advisorMeeting.reminder',
        {
          users: ['student-user'],
          requestId: 'm1',
          withName: 'Hana Adel',
          when: 'Sunday 13 Dec 2026, 10:00',
        },
      ],
      [
        'advisorMeeting.reminder',
        {
          users: ['advisor-user'],
          requestId: 'm1',
          withName: 'Ahmed Hassan',
          when: 'Sunday 13 Dec 2026, 10:00',
        },
      ],
    ]);
  });

  it('sends nothing when another run took the meeting', async () => {
    dueAre([meeting()]);
    AdvisorMeeting.findOneAndUpdate.mockResolvedValue(null);

    const result = await sendAdvisorMeetingReminders(NOW);
    expect(result).toEqual({ found: 1, sent: 0, failed: 0 });
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('keeps the claim when one of the two was notified, so nobody gets it twice', async () => {
    dueAre([meeting()]);
    notifyEvent.mockResolvedValueOnce({ sent: 0 });

    const result = await sendAdvisorMeetingReminders(NOW);
    expect(result).toEqual({ found: 1, sent: 1, failed: 0 });
    expect(AdvisorMeeting.updateOne).not.toHaveBeenCalled();
  });

  it('releases the claim when nobody could be notified and carries on', async () => {
    dueAre([meeting('m1'), meeting('m2')]);
    notifyEvent.mockResolvedValueOnce({ sent: 0 }).mockResolvedValueOnce({ sent: 0 });

    const result = await sendAdvisorMeetingReminders(NOW);
    expect(result).toEqual({ found: 2, sent: 1, failed: 1 });
    expect(AdvisorMeeting.updateOne).toHaveBeenCalledTimes(1);
    expect(AdvisorMeeting.updateOne).toHaveBeenCalledWith(
      { _id: 'm1', reminderSentAt: NOW },
      { $unset: { reminderSentAt: 1 } },
    );
  });

  it('runs from the job and returns the summary', async () => {
    dueAre([meeting()]);
    await expect(runAdvisorMeetingReminders(NOW)).resolves.toEqual({
      found: 1,
      sent: 1,
      failed: 0,
    });
  });
});

describe('sendAdvisorMeetingReminder (one meeting)', () => {
  it('only looks at that meeting', async () => {
    dueAre([meeting()]);
    await sendAdvisorMeetingReminder('m1', NOW);
    expect(AdvisorMeeting.find.mock.calls[0][0]).toMatchObject({ _id: 'm1', status: 'booked' });
  });

  it('does nothing without an id, instead of reminding every meeting', async () => {
    await expect(sendAdvisorMeetingReminder(undefined, NOW)).resolves.toEqual({
      found: 0,
      sent: 0,
      failed: 0,
    });
    expect(AdvisorMeeting.find).not.toHaveBeenCalled();
  });
});
