import { describe, it, expect, vi, beforeEach } from 'vitest';
import Notification from '../src/models/Notification.js';
import User from '../src/models/User.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { NOTIFICATION_EVENTS } from '../src/config/notificationEvents.js';

vi.mock('../src/models/Notification.js', () => ({ default: { create: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { find: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  Notification.create.mockResolvedValue({});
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
    User.find.mockReturnValue({ select: () => ({ lean: async () => [{ _id: 'c1' }, { _id: 'c2' }] }) });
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
});
