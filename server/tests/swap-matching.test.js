import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import SwapEntry from '../src/models/SwapEntry.js';
import SwapMatch from '../src/models/SwapMatch.js';
import Schedule from '../src/models/Schedule.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { emailMatchFound } from '../src/services/swapMarketEmail.service.js';
import {
  closeEntry,
  completeMatch,
  expireDueMatches,
  expireTermEntries,
} from '../src/services/swapMatch.service.js';
import {
  findSwapMatches,
  memberKeyOf,
  runMatching,
  runSwapMarketSweep,
  getLastSweepAt,
} from '../src/services/swapMatching.service.js';

// Sprint 3, Smart Swap Marketplace, SM-03: the matching engine. findSwapMatches is pure; runMatching is tested with
// mocked models (no database).

vi.mock('../src/models/SwapEntry.js', () => ({
  default: { find: vi.fn(), updateOne: vi.fn(), distinct: vi.fn() },
}));
vi.mock('../src/models/SwapMatch.js', () => ({ default: { find: vi.fn(), create: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/services/swapMatch.service.js', () => ({
  closeEntry: vi.fn(),
  completeMatch: vi.fn(),
  expireDueMatches: vi.fn(),
  expireTermEntries: vi.fn(),
  formatDeadline: () => '8 Dec 2026, 12:00',
}));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));
vi.mock('../src/services/swapMarketEmail.service.js', () => ({
  emailMatchFound: vi.fn(),
  emailSwapCompleted: vi.fn(),
}));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const TERM_ID = id(0x100);
const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-07T10:00:00.000Z');
const T = { 1: id(0xa1), 2: id(0xa2), 3: id(0xa3), 4: id(0xa4) }; // group number -> template id

const chain = (value) => {
  const query = { select: () => query, sort: () => query, lean: async () => value };
  return query;
};

// An entry of a student in group `from`, wanting `wants` in rank order. `auto` lists groups with auto-accept.
let seq = 0;
function entry(name, from, wants, { auto = [], age = 0 } = {}) {
  seq += 1;
  return {
    _id: id(0x500 + seq),
    student: id(0x700 + name.charCodeAt(0)),
    fromTemplate: T[from],
    fromGroup: from,
    preferences: wants.map((group, i) => ({
      template: T[group],
      groupNumber: group,
      rank: i + 1,
      autoAccept: auto.includes(group),
    })),
    createdAt: new Date(NOW.getTime() - age * HOUR),
  };
}
const moves = (match) => match.members.map((m) => `${m.entry.fromGroup}->${m.toGroup}`).sort();

beforeEach(() => {
  seq = 0;
});

describe('findSwapMatches (SM-03)', () => {
  it("finds a direct swap when two students want each other's group", () => {
    const [match, ...rest] = findSwapMatches([entry('A', 1, [2]), entry('B', 2, [1])]);
    expect(rest).toHaveLength(0);
    expect(match.type).toBe('direct');
    expect(moves(match)).toEqual(['1->2', '2->1']);
    expect(match.score).toBe(2);
  });

  it('finds a double switch (A to B, B to C, C to A) when no direct swap exists', () => {
    const [match, ...rest] = findSwapMatches([
      entry('A', 1, [2]),
      entry('B', 2, [3]),
      entry('C', 3, [1]),
    ]);
    expect(rest).toHaveLength(0);
    expect(match.type).toBe('cycle3');
    expect(moves(match)).toEqual(['1->2', '2->3', '3->1']);
  });

  it('prefers a direct swap over a cycle for the same students', () => {
    const a = entry('A', 1, [2, 3]);
    const b = entry('B', 2, [3, 1]);
    const c = entry('C', 3, [1]);
    const picked = findSwapMatches([a, b, c]);
    expect(picked[0].type).toBe('direct');
    expect(moves(picked[0])).toEqual(['1->2', '2->1']);
    // C is left alone: nobody else is free to close a cycle with them.
    expect(picked).toHaveLength(1);
  });

  it('among direct swaps, picks the lowest total rank first', () => {
    const a = entry('A', 1, [3, 2]); // wants 3 first, 2 second
    const b = entry('B', 2, [1]);
    const c = entry('C', 3, [1]);
    const [first] = findSwapMatches([a, b, c]);
    expect(moves(first)).toEqual(['1->3', '3->1']); // rank 1 + 1 beats rank 2 + 1
  });

  it('breaks equal ranks by the oldest entry', () => {
    const a = entry('A', 1, [2]);
    const b = entry('B', 2, [1], { age: 1 });
    const c = entry('C', 2, [1], { age: 5 }); // older
    const [first] = findSwapMatches([a, b, c]);
    expect(first.members.map((m) => String(m.entry._id))).toContain(String(c._id));
  });

  it('never puts one entry in two matches', () => {
    const a = entry('A', 1, [2]);
    const b = entry('B', 2, [1]);
    const c = entry('C', 2, [1]);
    const picked = findSwapMatches([a, b, c]);
    expect(picked).toHaveLength(1);
  });

  it('never forms cycles longer than three', () => {
    const picked = findSwapMatches([
      entry('A', 1, [2]),
      entry('B', 2, [3]),
      entry('C', 3, [4]),
      entry('D', 4, [1]),
    ]);
    expect(picked).toEqual([]);
  });

  it('skips a set of students that was matched before and cancelled (blockedKeys)', () => {
    const a = entry('A', 1, [2]);
    const b = entry('B', 2, [1]);
    const blockedKeys = new Set([memberKeyOf([a.student, b.student])]);
    expect(findSwapMatches([a, b], { blockedKeys })).toEqual([]);
  });

  it('carries auto-accept per member from the preference that matched', () => {
    const [match] = findSwapMatches([entry('A', 1, [2], { auto: [2] }), entry('B', 2, [1])]);
    const byFrom = Object.fromEntries(match.members.map((m) => [m.entry.fromGroup, m.autoAccept]));
    expect(byFrom).toEqual({ 1: true, 2: false });
  });

  it('builds the same memberKey whatever the order', () => {
    expect(memberKeyOf([id(2), id(1)])).toBe(memberKeyOf([id(1), id(2)]));
  });
});

describe('runMatching (SM-03)', () => {
  let a;
  let b;
  beforeEach(() => {
    vi.clearAllMocks();
    a = entry('A', 1, [2]);
    b = entry('B', 2, [1]);
    Term.findById.mockReturnValue(
      chain({ _id: TERM_ID, swapDeadline: new Date(NOW.getTime() + 72 * HOUR) }),
    );
    SwapEntry.find.mockReturnValue(chain([a, b]));
    Schedule.find.mockReturnValue(
      chain([
        { student: a.student, template: a.fromTemplate, status: 'processed' },
        { student: b.student, template: b.fromTemplate, status: 'processed' },
      ]),
    );
    SwapMatch.find.mockReturnValue(chain([]));
    Student.find.mockReturnValue(
      chain([
        { _id: a.student, user: id(0x901) },
        { _id: b.student, user: id(0x902) },
      ]),
    );
    SwapMatch.create.mockImplementation(async ([doc]) => [{ _id: id(0x800), ...doc }]);
    SwapEntry.updateOne.mockResolvedValue({ modifiedCount: 1 });
    completeMatch.mockResolvedValue({ completed: true });
  });

  it('creates a pending match, puts both entries on hold and notifies both students', async () => {
    const result = await runMatching(TERM_ID, { now: NOW });

    expect(result).toEqual({ created: 1, completed: 0, closed: 0 });
    expect(expireDueMatches).toHaveBeenCalledWith(NOW);
    const [[doc]] = SwapMatch.create.mock.calls[0];
    expect(doc).toMatchObject({ term: TERM_ID, type: 'direct', status: 'pending' });
    expect(doc.expiresAt).toEqual(new Date(NOW.getTime() + 24 * HOUR));
    expect(SwapEntry.updateOne).toHaveBeenCalledWith(
      { _id: a._id, status: 'searching' },
      expect.objectContaining({ $set: { status: 'on_hold', currentMatch: id(0x800) } }),
      { session: null },
    );
    expect(notifyEvent).toHaveBeenCalledTimes(2);
    expect(notifyEvent).toHaveBeenCalledWith(
      'swapMarket.matchFound',
      expect.objectContaining({ users: [id(0x901)], toGroup: 2, rank: 1, autoAccepted: false }),
    );
    expect(completeMatch).not.toHaveBeenCalled();
    expect(emailMatchFound).toHaveBeenCalledWith(
      expect.objectContaining({ _id: id(0x800), type: 'direct' }),
      { deadline: expect.any(String) },
    );
  });

  it('never lets the confirmation window run past the swap deadline', async () => {
    const deadline = new Date(NOW.getTime() + 3 * HOUR);
    Term.findById.mockReturnValue(chain({ _id: TERM_ID, swapDeadline: deadline }));
    await runMatching(TERM_ID, { now: NOW });
    expect(SwapMatch.create.mock.calls[0][0][0].expiresAt).toEqual(deadline);
  });

  it('completes the swap at once when every member chose auto-accept', async () => {
    a = entry('A', 1, [2], { auto: [2] });
    b = entry('B', 2, [1], { auto: [1] });
    SwapEntry.find.mockReturnValue(chain([a, b]));
    Schedule.find.mockReturnValue(
      chain([
        { student: a.student, template: a.fromTemplate, status: 'processed' },
        { student: b.student, template: b.fromTemplate, status: 'processed' },
      ]),
    );
    Student.find.mockReturnValue(
      chain([
        { _id: a.student, user: id(0x901) },
        { _id: b.student, user: id(0x902) },
      ]),
    );
    const result = await runMatching(TERM_ID, { now: NOW });
    expect(result).toEqual({ created: 1, completed: 1, closed: 0 });
    expect(completeMatch).toHaveBeenCalledWith(id(0x800), NOW);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('undoes the match when another run claimed one of the entries first', async () => {
    SwapEntry.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });
    const result = await runMatching(TERM_ID, { now: NOW });
    expect(result.created).toBe(0);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('closes an entry whose student moved to another group meanwhile', async () => {
    Schedule.find.mockReturnValue(
      chain([
        { student: a.student, template: T[3], status: 'processed' }, // moved through the manual flow
        { student: b.student, template: b.fromTemplate, status: 'processed' },
      ]),
    );
    const result = await runMatching(TERM_ID, { now: NOW });
    expect(closeEntry).toHaveBeenCalledWith(a, expect.objectContaining({ from: 'searching' }));
    expect(result).toEqual({ created: 0, completed: 0, closed: 1 });
  });

  it('does not rematch a set of students whose earlier match was cancelled', async () => {
    SwapMatch.find.mockReturnValue(chain([{ memberKey: memberKeyOf([a.student, b.student]) }]));
    const result = await runMatching(TERM_ID, { now: NOW });
    expect(result.created).toBe(0);
    expect(SwapMatch.create).not.toHaveBeenCalled();
  });

  it('after the swap deadline only expires what is left', async () => {
    Term.findById.mockReturnValue(
      chain({ _id: TERM_ID, swapDeadline: new Date(NOW.getTime() - HOUR) }),
    );
    const result = await runMatching(TERM_ID, { now: NOW });
    expect(expireTermEntries).toHaveBeenCalled();
    expect(SwapEntry.find).not.toHaveBeenCalled();
    expect(result).toEqual({ created: 0, completed: 0, closed: 0 });
  });

  it('answers 404 for an unknown term', async () => {
    Term.findById.mockReturnValue(chain(null));
    await expect(runMatching(TERM_ID, { now: NOW })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('runSwapMarketSweep (SM-03, SM-06)', () => {
  it('expires overdue matches and runs matching in every term with active entries', async () => {
    vi.clearAllMocks();
    SwapEntry.distinct.mockResolvedValue([TERM_ID]);
    Term.findById.mockReturnValue(
      chain({ _id: TERM_ID, swapDeadline: new Date(NOW.getTime() + HOUR) }),
    );
    SwapEntry.find.mockReturnValue(chain([]));
    Schedule.find.mockReturnValue(chain([]));
    const totals = await runSwapMarketSweep(NOW);
    expect(expireDueMatches).toHaveBeenCalledWith(NOW);
    expect(totals).toEqual({ terms: 1, created: 0, completed: 0, closed: 0 });
    expect(getLastSweepAt()).toEqual(NOW);
  });
});
