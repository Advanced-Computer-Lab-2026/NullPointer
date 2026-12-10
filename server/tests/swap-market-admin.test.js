import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import SwapEntry from '../src/models/SwapEntry.js';
import SwapMatch from '../src/models/SwapMatch.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { runMatching } from '../src/services/swapMatching.service.js';
import swapMarketRule from '../src/services/workflowRules/swapMarket.rule.js';
import SwapRequest from '../src/models/SwapRequest.js';
import Schedule from '../src/models/Schedule.js';

// Sprint 3, Smart Swap Marketplace, SM-08: the Coordinator's overview, matches list and "Run matching now",
// plus the marketplace workflow rule. Models are mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/SwapEntry.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/SwapMatch.js', () => ({
  default: { find: vi.fn(), countDocuments: vi.fn() },
}));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/SwapRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/services/swapMatching.service.js', () => ({
  runMatching: vi.fn(),
  getLastSweepAt: () => new Date('2026-12-07T09:45:00.000Z'),
}));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const TERM_ID = id(0x100);
const T1 = id(0xa1);
const T2 = id(0xa2);
const T3 = id(0xa3);
const S1 = id(0x501);
const S2 = id(0x502);
const BASE = '/api/swap-market';

const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    populate: () => query,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 'c@guc.edu.eg', fullName: 'C', role })}`;
};

const directMatch = (status) => ({
  _id: id(0x800),
  type: 'direct',
  status,
  createdAt: new Date('2026-12-07T08:00:00.000Z'),
  expiresAt: new Date('2026-12-08T08:00:00.000Z'),
  members: [
    {
      student: S1,
      fromTemplate: T1,
      fromGroup: 1,
      toTemplate: T2,
      toGroup: 2,
      rank: 1,
      confirmed: true,
      autoAccepted: false,
    },
    {
      student: S2,
      fromTemplate: T2,
      fromGroup: 2,
      toTemplate: T1,
      toGroup: 1,
      rank: 2,
      confirmed: false,
      autoAccepted: false,
    },
  ],
});

beforeEach(() => {
  vi.clearAllMocks();
  Term.findById.mockReturnValue(
    chain({
      _id: TERM_ID,
      academicYear: '2026/2027',
      season: 'Winter',
      swapDeadline: new Date('2026-12-20'),
    }),
  );
});

describe('GET /api/swap-market/terms (SM-08)', () => {
  it('lists the terms with their swap deadlines for the Coordinator', async () => {
    Term.find.mockReturnValue(
      chain([
        {
          _id: TERM_ID,
          academicYear: '2026/2027',
          season: 'Winter',
          swapDeadline: new Date('2026-12-20'),
          termStart: new Date('2026-09-01'),
        },
      ]),
    );
    const res = await request(app)
      .get(`${BASE}/terms`)
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ academicYear: '2026/2027', season: 'Winter' });
  });

  it('is for coordinators only', async () => {
    const res = await request(app)
      .get(`${BASE}/terms`)
      .set('Authorization', loginAs(ROLES.ADVISOR));
    expect(res.status).toBe(403);
  });
});

describe('GET /api/swap-market/overview (SM-08)', () => {
  it('counts the term totals', async () => {
    SwapEntry.find.mockReturnValue(
      chain([
        {
          status: 'searching',
          fromTemplate: T1,
          preferences: [{ template: T3 }, { template: T2 }],
        },
        { status: 'on_hold', fromTemplate: T2, preferences: [{ template: T1 }] },
        { status: 'completed', fromTemplate: T3, preferences: [{ template: T1 }] },
      ]),
    );
    SwapMatch.find.mockReturnValue(chain([directMatch('pending'), directMatch('completed')]));

    const res = await request(app)
      .get(`${BASE}/overview`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(res.status).toBe(200);
    const { totals, lastSweepAt } = res.body.data;
    expect(totals).toMatchObject({
      searching: 1,
      onHold: 1,
      pendingMatches: 1,
      completedMatches: 1,
      completedDirect: 1,
      studentsMoved: 2,
    });
    expect(res.body.data.groups).toBeUndefined();
    expect(lastSweepAt).toBe('2026-12-07T09:45:00.000Z');
  });

  it('is for coordinators only', async () => {
    const res = await request(app)
      .get(`${BASE}/overview`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(403);
  });

  it('rejects a bad term id', async () => {
    const res = await request(app)
      .get(`${BASE}/overview`)
      .query({ term: 'nope' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });

  it('answers 404 for an unknown term', async () => {
    Term.findById.mockReturnValue(chain(null));
    const res = await request(app)
      .get(`${BASE}/overview`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    expect(res.status).toBe(404);
  });
});

describe('GET /api/swap-market/matches (SM-08)', () => {
  it("lists matches with each member's student ID and name, filtered by status and type", async () => {
    SwapMatch.find.mockReturnValue(chain([directMatch('pending')]));
    SwapMatch.countDocuments.mockResolvedValue(1);
    Student.find.mockReturnValue(
      chain([
        { _id: S1, studentId: '58-1001', user: id(0x911) },
        { _id: S2, studentId: '58-1002', user: id(0x912) },
      ]),
    );
    User.find.mockReturnValue(
      chain([
        { _id: id(0x911), fullName: 'Sara Ali' },
        { _id: id(0x912), fullName: 'Omar Adel' },
      ]),
    );

    const res = await request(app)
      .get(`${BASE}/matches`)
      .query({ term: String(TERM_ID), status: 'pending', type: 'direct' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(res.status).toBe(200);
    expect(SwapMatch.find).toHaveBeenCalledWith({
      term: String(TERM_ID),
      status: 'pending',
      type: 'direct',
    });
    expect(res.body.data.meta).toMatchObject({ total: 1, page: 1 });
    expect(res.body.data.items[0].members[0]).toMatchObject({
      studentId: '58-1001',
      fullName: 'Sara Ali',
      fromGroup: 1,
      toGroup: 2,
      confirmed: true,
      state: 'confirmed',
    });
    expect(res.body.data.items[0].members[1].state).toBe('waiting');
  });

  it('marks the member who declined or left a cancelled match', async () => {
    SwapMatch.find.mockReturnValue(chain([{ ...directMatch('cancelled'), cancelledBy: S2 }]));
    SwapMatch.countDocuments.mockResolvedValue(1);
    Student.find.mockReturnValue(chain([]));
    User.find.mockReturnValue(chain([]));
    const res = await request(app)
      .get(`${BASE}/matches`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    expect(res.body.data.items[0].members.map((m) => m.state)).toEqual(['confirmed', 'declined']);
  });

  it('rejects an unknown status', async () => {
    const res = await request(app)
      .get(`${BASE}/matches`)
      .query({ term: String(TERM_ID), status: 'weird' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });
});

describe('POST /api/swap-market/run (SM-08)', () => {
  it('runs matching for the term now', async () => {
    runMatching.mockResolvedValue({ created: 1, completed: 0, closed: 0 });
    const res = await request(app)
      .post(`${BASE}/run`)
      .send({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    expect(runMatching).toHaveBeenCalledWith(String(TERM_ID));
    expect(res.body.data).toEqual({ created: 1, completed: 0, closed: 0 });
  });

  it('is refused to administrators', async () => {
    const res = await request(app)
      .post(`${BASE}/run`)
      .send({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.ADMINISTRATOR));
    expect(res.status).toBe(403);
  });
});

describe('swapMarket.rule (workflow status)', () => {
  const student = { _id: S1 };
  const entryIs = (doc) => SwapEntry.findOne.mockReturnValue(chain(doc));

  it('does not apply to advising students or students without entries', async () => {
    expect(await swapMarketRule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).toBeNull();
    entryIs(null);
    expect(await swapMarketRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toBeNull();
  });

  it('shows an active entry as an open swap request', async () => {
    entryIs({ status: 'on_hold', term: TERM_ID, updatedAt: new Date() });
    expect(await swapMarketRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toEqual({
      workflowStatus: 'Swap Request Open',
      blockingStep: 'Swap request awaiting review',
    });
  });

  it('shows a completed entry of the current term as Swap Completed', async () => {
    entryIs({ status: 'completed', term: TERM_ID, updatedAt: new Date('2026-12-07') });
    SwapRequest.findOne.mockReturnValue(chain(null));
    Schedule.findOne.mockReturnValue(chain({ term: TERM_ID }));
    expect(await swapMarketRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toEqual({
      workflowStatus: 'Swap Completed',
      blockingStep: null,
    });
  });

  it('steps aside when a newer manual swap request exists', async () => {
    entryIs({ status: 'completed', term: TERM_ID, updatedAt: new Date('2026-12-01') });
    SwapRequest.findOne.mockReturnValue(
      chain({ status: 'withdrawn', updatedAt: new Date('2026-12-05') }),
    );
    expect(await swapMarketRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toBeNull();
  });
});
