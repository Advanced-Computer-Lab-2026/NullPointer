import { describe, it, expect, vi, beforeEach } from 'vitest';
import AdvisorMeeting from '../src/models/AdvisorMeeting.js';
import { sendEmail } from '../src/utils/sendEmail.js';
import { runAdvisorMeetingReminders } from '../src/jobs/advisorMeetingReminders.job.js';
import {
  formatMeetingTime,
  reminderEmail,
  sendAdvisorMeetingReminder,
  sendAdvisorMeetingReminders,
} from '../src/services/advisorMeetingReminders.service.js';

// The reminder email about 24 hours before a booked advisor meeting. No email is really sent.
vi.mock('../src/models/AdvisorMeeting.js', () => ({
  default: { find: vi.fn(), findOneAndUpdate: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/utils/sendEmail.js', () => ({ sendEmail: vi.fn() }));

const NOW = new Date('2026-12-12T08:00:00Z');
const meeting = (id = 'm1') => ({
  _id: id,
  startAt: new Date('2026-12-13T08:00:00Z'), // Sunday 10:00 in Cairo
  studentUser: { fullName: 'Ahmed Hassan', email: `${id}@student.guc.edu.eg` },
  advisor: { fullName: 'Hana Adel' },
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
  sendEmail.mockResolvedValue({});
});

describe('the reminder email', () => {
  it('says the date and time in Cairo time', () => {
    expect(formatMeetingTime('2026-12-13T08:00:00Z')).toBe('Sunday 13 Dec 2026, 10:00');
  });

  it('names the advisor, the length and how to change the meeting, without the note', () => {
    const { subject, text } = reminderEmail({
      studentName: 'Ahmed Hassan',
      advisorName: 'Hana Adel',
      startAt: '2026-12-13T08:00:00Z',
    });
    expect(subject).toContain('Hana Adel');
    expect(text).toContain('Sunday 13 Dec 2026, 10:00 (Cairo time)');
    expect(text).toContain('15 minutes');
    expect(text).toContain('until 2 hours before');
    expect(text).toContain('Advisor meetings');
    expect(text).not.toMatch(/note/i);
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

  it('claims a meeting before sending to the student only', async () => {
    dueAre([meeting()]);
    const result = await sendAdvisorMeetingReminders(NOW);

    expect(result).toEqual({ found: 1, sent: 1, failed: 0 });
    expect(AdvisorMeeting.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'm1', status: 'booked', reminderSentAt: null, startAt: meeting().startAt },
      { $set: { reminderSentAt: NOW } },
    );
    expect(AdvisorMeeting.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      sendEmail.mock.invocationCallOrder[0],
    );
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe('m1@student.guc.edu.eg');
  });

  it('sends nothing when another run took the meeting', async () => {
    dueAre([meeting()]);
    AdvisorMeeting.findOneAndUpdate.mockResolvedValue(null);

    const result = await sendAdvisorMeetingReminders(NOW);
    expect(result).toEqual({ found: 1, sent: 0, failed: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('releases the claim of a failed email and carries on with the others', async () => {
    dueAre([meeting('m1'), meeting('m2')]);
    sendEmail.mockRejectedValueOnce(new Error('smtp down'));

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
