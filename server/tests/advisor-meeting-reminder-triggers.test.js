import { describe, it, expect, vi, beforeEach } from 'vitest';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisorAvailability from '../src/models/AdvisorAvailability.js';
import AdvisorMeeting from '../src/models/AdvisorMeeting.js';
import { sendAdvisorMeetingReminder } from '../src/services/advisorMeetingReminders.service.js';
import {
  bookMeeting,
  cancelMeeting,
  rescheduleMeeting,
} from '../src/services/myAdvisorMeetings.service.js';

// Booking and rescheduling start the reminder of that one meeting without waiting for it.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AdvisorAvailability.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AdvisorMeeting.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/advisorMeetingReminders.service.js', () => ({
  sendAdvisorMeetingReminder: vi.fn(),
}));

const NOW = new Date('2026-12-06T08:00:00Z'); // Sunday 10:00 in Cairo
const MONDAY_0900 = '2026-12-07T07:00:00.000Z';
const user = { _id: 'u1' };

const chain = (value) => {
  const query = {
    select: () => query,
    populate: () => query,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

const booked = {
  _id: 'm1',
  advisor: 'a1',
  student: 's1',
  startAt: new Date('2026-12-07T07:15:00Z'),
  endAt: new Date('2026-12-07T07:30:00Z'),
  status: 'booked',
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Student.findOne.mockReturnValue(chain({ _id: 's1', advisor: 'a1' }));
  User.findOne.mockReturnValue(chain({ _id: 'a1', fullName: 'Hana Adel' }));
  AdvisorAvailability.findOne.mockReturnValue(
    chain({ windows: [{ date: '2026-12-07', startTime: '09:00', endTime: '09:30' }] }),
  );
  AdvisorMeeting.find.mockReturnValue(chain([]));
  AdvisorMeeting.findOne.mockReturnValue(chain(null));
  AdvisorMeeting.create.mockImplementation(async (doc) => ({ _id: 'm9', ...doc }));
  sendAdvisorMeetingReminder.mockResolvedValue({ found: 1, sent: 1, failed: 0 });
});

describe('reminder on booking and rescheduling', () => {
  it('starts the reminder of the new booking', async () => {
    await bookMeeting(user, { startAt: MONDAY_0900 }, NOW);
    expect(sendAdvisorMeetingReminder).toHaveBeenCalledWith('m9', NOW);
  });

  it('books even while the email is still being sent', async () => {
    sendAdvisorMeetingReminder.mockReturnValue(new Promise(() => {}));
    const result = await bookMeeting(user, { startAt: MONDAY_0900 }, NOW);
    expect(result.status).toBe('booked');
  });

  it('books even when the reminder fails, and logs it', async () => {
    sendAdvisorMeetingReminder.mockRejectedValue(new Error('db down'));
    const result = await bookMeeting(user, { startAt: MONDAY_0900 }, NOW);

    expect(result.status).toBe('booked');
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
  });

  it('starts no reminder when the booking fails', async () => {
    AdvisorMeeting.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    await expect(bookMeeting(user, { startAt: MONDAY_0900 }, NOW)).rejects.toThrow();
    expect(sendAdvisorMeetingReminder).not.toHaveBeenCalled();
  });

  it('starts the reminder after a reschedule', async () => {
    AdvisorMeeting.findOne.mockReturnValue(chain(booked));
    AdvisorMeeting.findOneAndUpdate.mockReturnValue(
      chain({ ...booked, startAt: new Date(MONDAY_0900) }),
    );
    await rescheduleMeeting(user, 'm1', { startAt: MONDAY_0900 }, NOW);
    expect(sendAdvisorMeetingReminder).toHaveBeenCalledWith('m1', NOW);
  });

  it('starts no reminder on cancel', async () => {
    AdvisorMeeting.findOne.mockReturnValue(chain(booked));
    AdvisorMeeting.findOneAndUpdate.mockReturnValue(chain({ ...booked, status: 'cancelled' }));
    await cancelMeeting(user, 'm1', {}, NOW);
    expect(sendAdvisorMeetingReminder).not.toHaveBeenCalled();
  });
});
