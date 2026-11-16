import { describe, it, expect, vi, beforeEach } from 'vitest';
import Notification from '../src/models/Notification.js';
import User from '../src/models/User.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { NOTIFICATION_EVENTS } from '../src/config/notificationEvents.js';
import { ROLES, ROLE_VALUES } from '../src/config/constants.js';

vi.mock('../src/models/Notification.js', () => ({ default: { create: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { find: vi.fn() } }));

// User.find(...).select().lean() resolves to `users`.
const usersFound = (users) => ({ select: () => ({ lean: async () => users }) });

// By default every named user has the event's role, so only the audience tests below drop anyone.
beforeEach(() => {
  vi.clearAllMocks();
  Notification.create.mockResolvedValue({});
  User.find.mockImplementation((filter) =>
    usersFound((filter?._id?.$in ?? []).map((id) => ({ _id: id }))),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('notifyEvent', () => {
  it('notifies the named users once each, with the event type, title and reference', async () => {
    const result = await notifyEvent('swap.completed', { users: ['u1', 'u2', 'u1'], newGroup: 4, requestId: 'r1' });
    expect(result).toEqual({ sent: 2 });
    expect(Notification.create).toHaveBeenCalledTimes(2);
    expect(Notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        user: 'u1',
        type: 'swap',
        event: 'swap.completed',
        title: 'Schedule swap completed',
        ref: { kind: 'SwapRequest', id: 'r1' },
      }),
    );
    expect(Notification.create.mock.calls[0][0].message).toContain('group is now 4');
  });

  it('never notifies the person who did the action', async () => {
    const result = await notifyEvent('swap.completed', { users: ['u1', 'u2'], actor: 'u1' });
    expect(result.sent).toBe(1);
    expect(Notification.create.mock.calls[0][0].user).toBe('u2');
  });

  it('sends role events to every active user of that role', async () => {
    User.find.mockReturnValue(usersFound([{ _id: 'c1' }, { _id: 'c2' }]));
    const result = await notifyEvent('graduationPlan.submitted', { advisorName: 'Dr Mona', studentName: 'Layla' });
    expect(User.find).toHaveBeenCalledWith({ role: 'coordinator', isActive: true });
    expect(result.sent).toBe(2);
    expect(Notification.create.mock.calls[0][0].message).toContain('Dr Mona');
  });

  it('does not throw when saving a notification fails, and counts only the saved ones', async () => {
    Notification.create.mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce({});
    const result = await notifyEvent('payment.paid', { users: ['u1', 'u2'], amount: 800 });
    expect(result.sent).toBe(1);
  });

  it('throws for an unknown event key outside production, so a typo is caught', async () => {
    await expect(notifyEvent('swap.complete', { users: ['u1'] })).rejects.toThrow(/Unknown notification event/);
  });

  it('keeps titles and messages inside the model limits', async () => {
    await notifyEvent('slotChange.decided', { users: ['u1'], decision: 'approved', note: 'x'.repeat(2000) });
    const saved = Notification.create.mock.calls[0][0];
    expect(saved.title.length).toBeLessThanOrEqual(120);
    expect(saved.message.length).toBeLessThanOrEqual(1000);
  });

  // REQ-102: a cancelled deferred charge and a refund tell the student what happened and why
  it('says a deferred charge was cancelled and a payment refunded, with the reason as the note', async () => {
    await notifyEvent('payment.deferralCancelled', { users: ['u1'], amount: 2400, note: 'Course dropped' });
    await notifyEvent('payment.refunded', { users: ['u1'], amount: 2400, note: 'Course dropped' });
    const [cancelled, refunded] = Notification.create.mock.calls.map((call) => call[0]);
    expect(cancelled).toMatchObject({ type: 'payment', event: 'payment.deferralCancelled', title: 'Deferred charge cancelled' });
    expect(cancelled.message).toBe(
      'EGP 2400 was removed from your next installment. Nothing is due for it. Note: Course dropped',
    );
    expect(refunded.message).toBe('EGP 2400 was refunded to your wallet. Note: Course dropped');
  });

  it('has a recipients rule on every catalogue entry', () => {
    for (const [key, event] of Object.entries(NOTIFICATION_EVENTS)) {
      expect(event.recipients === 'users' || typeof event.recipients?.role === 'string', key).toBe(true);
    }
  });

  it('has an audience of roles on every catalogue entry', () => {
    for (const [key, event] of Object.entries(NOTIFICATION_EVENTS)) {
      expect(Array.isArray(event.audience) && event.audience.length > 0, key).toBe(true);
      for (const role of event.audience) expect(ROLE_VALUES, key).toContain(role);
    }
  });
});

// REQ-117: "Only events relevant to the student's type and own requests are sent."
describe('notifyEvent audience (REQ-117, REQ-119)', () => {
  // The users of the test: their id is also their role's name.
  const roleOf = { normal: ROLES.NORMAL_STUDENT, advising: ROLES.ADVISING_STUDENT, advisor: ROLES.ADVISOR };
  beforeEach(() => {
    User.find.mockImplementation((filter) =>
      usersFound(
        (filter._id.$in ?? [])
          .filter((id) => filter.role.$in.includes(roleOf[id]))
          .map((id) => ({ _id: id })),
      ),
    );
  });
  const sentTo = () => Notification.create.mock.calls.map((call) => call[0].user);

  it('asks only for named users whose role is in the event audience', async () => {
    await notifyEvent('swap.completed', { users: ['normal', 'advising'] });
    expect(User.find).toHaveBeenCalledWith({ _id: { $in: ['normal', 'advising'] }, role: { $in: [ROLES.NORMAL_STUDENT] } });
  });

  it('sends swap events to normal students only', async () => {
    for (const key of ['swap.requested', 'swap.completed', 'swap.expired']) {
      Notification.create.mockClear();
      await notifyEvent(key, { users: ['normal', 'advising', 'advisor'] });
      expect(sentTo(), key).toEqual(['normal']);
    }
  });

  it('sends advising, schedule, extra-hours, payment, graduation and exit-exam events to advising students only', async () => {
    const keys = [
      'advising.readyForReview', 'slotChange.decided', 'schedule.processed', 'schedule.reopened',
      'extraHours.decided', 'payment.paid', 'payment.deferred', 'payment.refunded', 'payment.deferralCancelled',
      'graduationPlan.decided', 'exitExam.decided', 'mandatoryRemoval.scheduleChanged',
    ];
    for (const key of keys) {
      Notification.create.mockClear();
      const result = await notifyEvent(key, { users: ['normal', 'advising', 'advisor'] });
      expect(sentTo(), key).toEqual(['advising']);
      expect(result.sent, key).toBe(1);
    }
  });

  it('sends assignment and slot-change submit or withdraw events to advisors only (REQ-119)', async () => {
    for (const key of ['advisor.studentAssigned', 'slotChange.submitted', 'slotChange.withdrawn']) {
      Notification.create.mockClear();
      await notifyEvent(key, { users: ['normal', 'advising', 'advisor'] });
      expect(sentTo(), key).toEqual(['advisor']);
    }
  });

  it('sends nothing when no named user is in the audience', async () => {
    const result = await notifyEvent('swap.completed', { users: ['advising'] });
    expect(result).toEqual({ sent: 0 });
    expect(Notification.create).not.toHaveBeenCalled();
  });

  it('does not look up roles when there is nobody to notify', async () => {
    const result = await notifyEvent('swap.completed', { users: ['normal'], actor: 'normal' });
    expect(result).toEqual({ sent: 0 });
    expect(User.find).not.toHaveBeenCalled();
  });

  it('logs and sends nothing when the role lookup fails, without throwing', async () => {
    User.find.mockImplementation(() => { throw new Error('db down'); });
    await expect(notifyEvent('swap.completed', { users: ['normal'] })).resolves.toEqual({ sent: 0 });
    expect(console.error).toHaveBeenCalled();
  });
});
