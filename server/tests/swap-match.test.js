import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import SwapEntry from '../src/models/SwapEntry.js';
import SwapMatch from '../src/models/SwapMatch.js';
import SwapRequest from '../src/models/SwapRequest.js';
import Schedule from '../src/models/Schedule.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { getSwapDestinations } from '../src/services/swapDestination.service.js';
import { runMatching } from '../src/services/swapMatching.service.js';
import { emailSwapCompleted } from '../src/services/swapMarketEmail.service.js';
import {
  closeEntry,
  completeMatch,
  confirmMatch,
  declineMatch,
  expireDueMatches,
  expireTermEntries,
  formatDeadline,
  getMyMatch,
} from '../src/services/swapMatch.service.js';

// Sprint 3, Smart Swap Marketplace: the life of a match (SM-04 confirm and decline, SM-05 complete, SM-06 expire).
// Models and helpers are mocked, so no database is needed.

vi.mock('../src/models/SwapEntry.js', () => ({
  default: { updateOne: vi.fn(), findById: vi.fn(), find: vi.fn() },
}));
vi.mock('../src/models/SwapMatch.js', () => ({
  default: { findById: vi.fn(), updateOne: vi.fn(), find: vi.fn() },
}));
vi.mock('../src/models/SwapRequest.js', () => ({ default: { updateMany: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { findOne: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({
  default: { findOne: vi.fn(), findById: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/Term.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/services/swapDestination.service.js', () => ({ getSwapDestinations: vi.fn() }));
vi.mock('../src/services/swapMatching.service.js', () => ({ runMatching: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));
vi.mock('../src/services/swapMarketEmail.service.js', () => ({
  emailMatchFound: vi.fn(),
  emailSwapCompleted: vi.fn(),
}));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-07T10:00:00.000Z');
const TERM_ID = id(0x100);
const MATCH_ID = id(0x800);
const T1 = id(0xa1);
const T2 = id(0xa2);
const A = { student: id(0x501), user: id(0x901), entry: id(0x601), schedule: id(0x301) };
const B = { student: id(0x502), user: id(0x902), entry: id(0x602), schedule: id(0x302) };

const chain = (value) => {
  const query = { select: () => query, sort: () => query, lean: async () => value };
  return query;
};

// A direct-swap match: A moves from group 1 to 2 (rank 1), B from 2 to 1 (rank 2).
function makeMatch(overrides = {}, members = {}) {
  return {
    _id: MATCH_ID,
    term: TERM_ID,
    type: 'direct',
    status: 'pending',
    expiresAt: new Date(NOW.getTime() + 20 * HOUR),
    createdAt: new Date(NOW.getTime() - 4 * HOUR),
    members: [
      {
        entry: A.entry,
        student: A.student,
        user: A.user,
        fromTemplate: T1,
        fromGroup: 1,
        toTemplate: T2,
        toGroup: 2,
        rank: 1,
        confirmed: false,
        autoAccepted: false,
        ...members.a,
      },
      {
        entry: B.entry,
        student: B.student,
        user: B.user,
        fromTemplate: T2,
        fromGroup: 2,
        toTemplate: T1,
        toGroup: 1,
        rank: 2,
        confirmed: false,
        autoAccepted: false,
        ...members.b,
      },
    ],
    ...overrides,
  };
}

let stored;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  stored = makeMatch();
  SwapMatch.findById.mockImplementation(() => chain(stored));
  SwapMatch.updateOne.mockResolvedValue({ modifiedCount: 1 });
  SwapMatch.find.mockReturnValue(chain([]));
  SwapEntry.updateOne.mockResolvedValue({ modifiedCount: 1 });
  SwapEntry.findById.mockImplementation((entryId) =>
    chain({ _id: entryId, status: 'on_hold', currentMatch: MATCH_ID }),
  );
  SwapEntry.find.mockReturnValue(chain([]));
  SwapRequest.updateMany.mockResolvedValue({ modifiedCount: 0 });
  Student.findOne.mockReturnValue(chain({ _id: A.student, user: A.user }));
  Student.findById.mockImplementation((studentId) => chain({ _id: studentId, user: id(0x999) }));
  Student.updateOne.mockResolvedValue({ modifiedCount: 1 });
  Term.findById.mockReturnValue(
    chain({ _id: TERM_ID, swapDeadline: new Date(NOW.getTime() + 72 * HOUR) }),
  );
  Schedule.findOne.mockImplementation(({ student }) =>
    chain(
      String(student) === String(A.student)
        ? { _id: A.schedule, status: 'processed', template: T1, groupNumber: 1 }
        : { _id: B.schedule, status: 'processed', template: T2, groupNumber: 2 },
    ),
  );
  Schedule.updateOne.mockResolvedValue({ modifiedCount: 1 });
  getSwapDestinations.mockImplementation(async (userId) =>
    String(userId) === String(A.user)
      ? {
          currentGroup: { templateId: T1, groupNumber: 1 },
          destinations: [{ templateId: T2, groupNumber: 2 }],
        }
      : {
          currentGroup: { templateId: T2, groupNumber: 2 },
          destinations: [{ templateId: T1, groupNumber: 1 }],
        },
  );
});

describe('formatDeadline', () => {
  it('formats in Cairo time', () => {
    expect(formatDeadline(new Date('2026-12-07T13:30:00.000Z'))).toBe('7 Dec 2026, 15:30');
  });
});

describe('getMyMatch (SM-04)', () => {
  it('shows the member their own move, the confirmation count and both timetables, without other identities', async () => {
    const view = await getMyMatch({ _id: A.user }, MATCH_ID, NOW);
    expect(view).toMatchObject({
      type: 'direct',
      status: 'pending',
      membersCount: 2,
      confirmedCount: 0,
      me: { fromGroup: 1, toGroup: 2, rank: 1, confirmed: false },
      groups: { current: { groupNumber: 1 }, next: { groupNumber: 2 } },
    });
    expect(JSON.stringify(view)).not.toContain(String(B.student));
  });

  it('answers 404 to a student who is not a member', async () => {
    Student.findOne.mockReturnValue(chain({ _id: id(0x5ff), user: id(0x9ff) }));
    await expect(getMyMatch({ _id: id(0x9ff) }, MATCH_ID, NOW)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('confirmMatch (SM-04, SM-05)', () => {
  it('records the confirmation and waits for the other member', async () => {
    SwapMatch.findById
      .mockReturnValueOnce(chain(stored))
      .mockReturnValue(chain(makeMatch({}, { a: { confirmed: true } })));
    const view = await confirmMatch({ _id: A.user }, MATCH_ID, NOW);

    expect(SwapMatch.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: MATCH_ID, status: 'pending' }),
      { $set: { 'members.$.confirmed': true, 'members.$.confirmedAt': NOW } },
    );
    expect(view).toMatchObject({ status: 'pending', confirmedCount: 1, me: { confirmed: true } });
    expect(Schedule.updateOne).not.toHaveBeenCalled();
  });

  it('completes the swap when the last member confirms: both schedules move in one transaction', async () => {
    const allConfirmed = makeMatch({}, { a: { confirmed: true }, b: { confirmed: true } });
    SwapMatch.findById
      .mockReturnValueOnce(chain(makeMatch({}, { b: { confirmed: true } }))) // loaded by A
      .mockReturnValueOnce(chain(allConfirmed)) // after the update
      .mockReturnValueOnce(chain(allConfirmed)) // completeMatch
      .mockReturnValue(chain({ ...allConfirmed, status: 'completed', completedAt: NOW }));

    const view = await confirmMatch({ _id: A.user }, MATCH_ID, NOW);

    expect(view.status).toBe('completed');
    expect(Schedule.updateOne).toHaveBeenCalledWith(
      { _id: A.schedule, template: T1 },
      { $set: { template: T2, groupNumber: 2 } },
      { session: null },
    );
    expect(Schedule.updateOne).toHaveBeenCalledWith(
      { _id: B.schedule, template: T2 },
      { $set: { template: T1, groupNumber: 1 } },
      { session: null },
    );
    expect(Student.updateOne).toHaveBeenCalledWith(
      { _id: A.student },
      { $set: { groupNumber: 2 } },
      { session: null },
    );
    expect(SwapEntry.updateOne).toHaveBeenCalledWith(
      { _id: A.entry, status: 'on_hold', currentMatch: MATCH_ID },
      expect.objectContaining({ $set: { status: 'completed' } }),
      { session: null },
    );
    expect(recomputeWorkflowState).toHaveBeenCalledWith(A.student);
    expect(recomputeWorkflowState).toHaveBeenCalledWith(B.student);
    expect(notifyEvent).toHaveBeenCalledWith(
      'swapMarket.completed',
      expect.objectContaining({ users: [B.user], newGroup: 1, rank: 2 }),
    );
    expect(emailSwapCompleted).toHaveBeenCalledWith(expect.objectContaining({ _id: MATCH_ID }));
  });

  it('refuses a match that is no longer pending', async () => {
    stored = makeMatch({ status: 'cancelled' });
    await expect(confirmMatch({ _id: A.user }, MATCH_ID, NOW)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('expires an overdue match instead of confirming it, and sends everyone back to searching', async () => {
    stored = makeMatch({ expiresAt: new Date(NOW.getTime() - HOUR) });
    await expect(confirmMatch({ _id: A.user }, MATCH_ID, NOW)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(SwapMatch.updateOne).toHaveBeenCalledWith(
      { _id: MATCH_ID, status: 'pending' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'expired' }) }),
      { session: null },
    );
    expect(runMatching).toHaveBeenCalledWith(TERM_ID, { now: NOW });
  });
});

describe('completeMatch (SM-05)', () => {
  beforeEach(() => {
    stored = makeMatch({}, { a: { confirmed: true }, b: { confirmed: true } });
  });

  it("cancels instead when a member's group changed, closes that entry and releases the other", async () => {
    Schedule.findOne.mockImplementation(({ student }) =>
      chain(
        String(student) === String(A.student)
          ? { _id: A.schedule, status: 'processed', template: id(0xa9), groupNumber: 9 } // moved meanwhile
          : { _id: B.schedule, status: 'processed', template: T2, groupNumber: 2 },
      ),
    );
    const result = await completeMatch(MATCH_ID, NOW);

    expect(result.completed).toBe(false);
    expect(Schedule.updateOne).not.toHaveBeenCalled();
    expect(SwapEntry.updateOne).toHaveBeenCalledWith(
      { _id: A.entry, status: 'on_hold', currentMatch: MATCH_ID },
      expect.objectContaining({ $set: { status: 'withdrawn', currentMatch: null } }),
      { session: null },
    );
    expect(SwapEntry.updateOne).toHaveBeenCalledWith(
      { _id: B.entry, status: 'on_hold', currentMatch: MATCH_ID },
      expect.objectContaining({ $set: { status: 'searching', currentMatch: null } }),
      { session: null },
    );
    expect(notifyEvent).toHaveBeenCalledWith(
      'swapMarket.cancelled',
      expect.objectContaining({ users: [B.user], backToSearching: true }),
    );
  });

  it('cancels when the new group is no longer an eligible destination', async () => {
    getSwapDestinations.mockResolvedValue({ currentGroup: { templateId: T1 }, destinations: [] });
    const result = await completeMatch(MATCH_ID, NOW);
    expect(result.completed).toBe(false);
    expect(Schedule.updateOne).not.toHaveBeenCalled();
  });

  it('expires the match when the swap deadline has passed', async () => {
    Term.findById.mockReturnValue(
      chain({ _id: TERM_ID, swapDeadline: new Date(NOW.getTime() - HOUR) }),
    );
    const result = await completeMatch(MATCH_ID, NOW);
    expect(result.completed).toBe(false);
    expect(SwapMatch.updateOne).toHaveBeenCalledWith(
      { _id: MATCH_ID, status: 'pending' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'expired' }) }),
      { session: null },
    );
  });

  it('closes any open manual swap request of the members in that term', async () => {
    await completeMatch(MATCH_ID, NOW);
    expect(SwapRequest.updateMany).toHaveBeenCalledWith(
      { student: A.student, term: TERM_ID, status: 'open' },
      expect.objectContaining({ $set: { status: 'withdrawn' } }),
      { session: null },
    );
  });

  it('does nothing when a member has not confirmed', async () => {
    stored = makeMatch({}, { a: { confirmed: true } });
    const result = await completeMatch(MATCH_ID, NOW);
    expect(result.completed).toBe(false);
    expect(SwapMatch.updateOne).not.toHaveBeenCalled();
  });

  it('rolls back and cancels when a schedule moved between the checks and the transaction', async () => {
    Schedule.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });
    const result = await completeMatch(MATCH_ID, NOW);
    expect(result.completed).toBe(false);
    expect(notifyEvent).not.toHaveBeenCalledWith('swapMarket.completed', expect.anything());
    expect(emailSwapCompleted).not.toHaveBeenCalled();
    expect(runMatching).toHaveBeenCalled();
  });
});

describe('declineMatch (SM-04, SM-06)', () => {
  it('cancels the match, withdraws the decliner and sends the other member back to searching', async () => {
    const result = await declineMatch({ _id: A.user }, MATCH_ID, {}, NOW);

    expect(result).toEqual({ matchStatus: 'cancelled', entryStatus: 'withdrawn' });
    expect(SwapMatch.updateOne).toHaveBeenCalledWith(
      { _id: MATCH_ID, status: 'pending' },
      {
        $set: expect.objectContaining({
          status: 'cancelled',
          cancelledBy: A.student,
          endedAt: NOW,
        }),
      },
      { session: null },
    );
    expect(SwapEntry.updateOne).toHaveBeenCalledWith(
      { _id: A.entry, status: 'on_hold', currentMatch: MATCH_ID },
      expect.objectContaining({ $set: { status: 'withdrawn', currentMatch: null } }),
      { session: null },
    );
    expect(SwapEntry.updateOne).toHaveBeenCalledWith(
      { _id: B.entry, status: 'on_hold', currentMatch: MATCH_ID },
      expect.objectContaining({ $set: { status: 'searching', currentMatch: null } }),
      { session: null },
    );
    // Only the other member is told; the decliner did it themselves.
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    expect(notifyEvent).toHaveBeenCalledWith(
      'swapMarket.cancelled',
      expect.objectContaining({ users: [B.user] }),
    );
    expect(runMatching).toHaveBeenCalledWith(TERM_ID, { now: NOW });
  });

  it('keeps the decliner in the marketplace when they ask to', async () => {
    const result = await declineMatch({ _id: A.user }, MATCH_ID, { keepSearching: true }, NOW);
    expect(result.entryStatus).toBe('searching');
  });

  it('answers 409 when the match already ended', async () => {
    SwapMatch.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(declineMatch({ _id: A.user }, MATCH_ID, {}, NOW)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe('expiry (SM-06)', () => {
  it('expires overdue pending matches and releases their members', async () => {
    SwapMatch.find.mockReturnValue(
      chain([makeMatch({ expiresAt: new Date(NOW.getTime() - HOUR) })]),
    );
    const expired = await expireDueMatches(NOW);
    expect(expired).toBe(1);
    expect(SwapMatch.find).toHaveBeenCalledWith({ status: 'pending', expiresAt: { $lt: NOW } });
    expect(notifyEvent).toHaveBeenCalledWith(
      'swapMarket.expired',
      expect.objectContaining({ backToSearching: true }),
    );
  });

  it('expires every searching entry of a term after its swap deadline', async () => {
    SwapEntry.find.mockReturnValue(chain([{ _id: A.entry, student: A.student }]));
    const expired = await expireTermEntries({ _id: TERM_ID }, NOW);
    expect(expired).toBe(1);
    expect(SwapEntry.updateOne).toHaveBeenCalledWith(
      { _id: A.entry, status: 'searching' },
      expect.objectContaining({ $set: { status: 'expired' } }),
    );
    expect(notifyEvent).toHaveBeenCalledWith('swapMarket.entryClosed', expect.anything());
  });

  it('closeEntry withdraws a stale entry and tells the student', async () => {
    const closed = await closeEntry(
      { _id: A.entry, student: A.student },
      { from: 'searching', reason: 'Moved', now: NOW },
    );
    expect(closed).toBe(true);
    expect(notifyEvent).toHaveBeenCalledWith(
      'swapMarket.entryClosed',
      expect.objectContaining({ reason: 'Moved' }),
    );
  });
});
