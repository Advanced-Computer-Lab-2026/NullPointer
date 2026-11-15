import { describe, it, expect, vi, beforeEach } from 'vitest';
import Notification from '../src/models/Notification.js';
import User from '../src/models/User.js';
import { notifyEvent } from '../src/services/notification.service.js';

// REQ-120: the Coordinator is notified when a graduation plan is submitted or when an exit-exam, mandatory-course
// removal, extra-hours or financial-reversal request requires action. Each event goes to every active Coordinator
// except the person who did the action. The real notifyEvent and catalogue are used; only the models are mocked.
vi.mock('../src/models/Notification.js', () => ({ default: { create: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { find: vi.fn() } }));

const COORDINATORS = ['c1', 'c2', 'c3'];

beforeEach(() => {
  vi.clearAllMocks();
  Notification.create.mockResolvedValue({});
  User.find.mockReturnValue({
    select: () => ({ lean: async () => COORDINATORS.map((_id) => ({ _id })) }),
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const sentTo = () => Notification.create.mock.calls.map(([n]) => n.user);

describe('Coordinator notifications (REQ-120)', () => {
  it.each([
    ['graduationPlan.submitted', 'Graduation plan submitted', 'GraduationPlan'],
    ['exitExam.requested', 'Exit-exam request needs a decision', 'ExitExamRequest'],
    ['mandatoryRemoval.requested', 'Mandatory-course removal needs a decision', 'MandatoryRemovalRequest'],
    ['extraHours.requested', 'Extra-hours request needs a decision', 'ExtraHoursRequest'],
    ['reversal.requested', 'Financial reversal needs action', 'FinancialRecord'],
  ])('%s reaches every active Coordinator', async (event, title, kind) => {
    const result = await notifyEvent(event, {
      requestId: 'r1',
      advisorName: 'Hana Adel',
      studentName: 'Ahmed Hassan',
      courseCode: 'CSEN 601',
    });

    expect(User.find).toHaveBeenCalledWith({ role: 'coordinator', isActive: true });
    expect(result).toEqual({ sent: 3 });
    expect(sentTo()).toEqual(COORDINATORS);
    expect(Notification.create).toHaveBeenCalledWith(
      expect.objectContaining({ event, title, ref: { kind, id: 'r1' } }),
    );
  });

  it('says who asked for extra hours and for which student', async () => {
    await notifyEvent('extraHours.requested', { advisorName: 'Hana Adel', studentName: 'Ahmed Hassan' });
    expect(Notification.create.mock.calls[0][0].message).toBe(
      'Hana Adel requested extra hours for Ahmed Hassan.',
    );
  });

  it('does not notify the Coordinator who made the request themselves', async () => {
    const result = await notifyEvent('extraHours.requested', { actor: 'c2', requestId: 'r1' });
    expect(result.sent).toBe(2);
    expect(sentTo()).toEqual(['c1', 'c3']);
  });

  it('sends nothing when there is no active Coordinator', async () => {
    User.find.mockReturnValue({ select: () => ({ lean: async () => [] }) });
    const result = await notifyEvent('extraHours.requested', { requestId: 'r1' });
    expect(result.sent).toBe(0);
    expect(Notification.create).not.toHaveBeenCalled();
  });
});
