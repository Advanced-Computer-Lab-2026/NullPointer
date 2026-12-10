import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import SwapEntry from '../src/models/SwapEntry.js';
import SwapMatch from '../src/models/SwapMatch.js';
import SwapRequest from '../src/models/SwapRequest.js';
import Schedule from '../src/models/Schedule.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { getSwapDestinations } from '../src/services/swapDestination.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { runMatching } from '../src/services/swapMatching.service.js';
import {
  confirmMatch,
  declineMatch,
  expireDueMatches,
  expireTermEntries,
  getMyMatch,
} from '../src/services/swapMatch.service.js';
import { displayStatus } from '../src/services/swapEntry.service.js';

// Sprint 3, Smart Swap Marketplace: the normal student's routes. SM-01 join, SM-02 edit and withdraw, SM-07 my entry,
// SM-04 the match routes (which call the match lifecycle service). Models are mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/SwapEntry.js', () => ({
  default: {
    findOne: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    updateOne: vi.fn(),
    countDocuments: vi.fn(),
  },
}));
vi.mock('../src/models/SwapMatch.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/SwapRequest.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/services/swapDestination.service.js', () => ({ getSwapDestinations: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/services/swapMatching.service.js', () => ({
  runMatching: vi.fn(),
  getLastSweepAt: () => null,
}));
vi.mock('../src/services/swapMatch.service.js', () => ({
  getMyMatch: vi.fn(),
  confirmMatch: vi.fn(),
  declineMatch: vi.fn(),
  expireDueMatches: vi.fn(),
  expireTermEntries: vi.fn(),
}));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const TERM_ID = id(0x100);
const ENTRY_ID = id(0x601);
const MATCH_ID = id(0x800);
const T1 = id(0xa1); // my group 1
const T2 = id(0xa2); // group 2
const T4 = id(0xa4); // group 4
const OTHER = id(0xaf); // a group with other courses
const BASE = '/api/swap-market';
const HOUR = 60 * 60 * 1000;

const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

const loginAs = (role = ROLES.NORMAL_STUDENT) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 's@student.guc.edu.eg', fullName: 'S', role })}`;
};

const term = (deadlineOffset = 72 * HOUR) => ({
  _id: TERM_ID,
  academicYear: '2026/2027',
  season: 'Winter',
  swapDeadline: new Date(Date.now() + deadlineOffset),
});

const searchingEntry = (overrides = {}) => ({
  _id: ENTRY_ID,
  student: STUDENT_ID,
  term: TERM_ID,
  fromTemplate: T1,
  fromGroup: 1,
  preferences: [
    { template: T2, groupNumber: 2, rank: 1, autoAccept: false },
    { template: T4, groupNumber: 4, rank: 2, autoAccept: true },
  ],
  status: 'searching',
  currentMatch: null,
  history: [{ event: 'joined', at: new Date('2026-12-07T08:00:00.000Z'), match: null, note: '' }],
  createdAt: new Date('2026-12-07T08:00:00.000Z'),
  ...overrides,
});

const onHoldEntry = () =>
  searchingEntry({
    status: 'on_hold',
    currentMatch: MATCH_ID,
    history: [
      { event: 'joined', at: new Date('2026-12-07T08:00:00.000Z'), match: null, note: '' },
      { event: 'matched', at: new Date('2026-12-07T09:00:00.000Z'), match: MATCH_ID, note: '' },
    ],
  });

const pendingMatch = (confirmedMe = false) => ({
  _id: MATCH_ID,
  type: 'cycle3',
  status: 'pending',
  expiresAt: new Date(Date.now() + 20 * HOUR),
  members: [
    { student: STUDENT_ID, toGroup: 2, rank: 1, confirmed: confirmedMe, autoAccepted: false },
    { student: id(0x502), toGroup: 3, rank: 1, confirmed: true, autoAccepted: true },
    { student: id(0x503), toGroup: 1, rank: 2, confirmed: false, autoAccepted: false },
  ],
});

let activeEntry; // what findOne returns for the active-entry lookup
let storedEntry; // what findById returns after a change
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  activeEntry = null;
  storedEntry = searchingEntry();
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID }));
  Term.findById.mockReturnValue(chain(term()));
  Schedule.findOne.mockReturnValue(
    chain({ _id: id(0x301), status: 'processed', template: T1, groupNumber: 1 }),
  );
  SwapRequest.exists.mockResolvedValue(null);
  SwapEntry.findOne.mockImplementation((filter) =>
    chain(filter.status ? activeEntry : (activeEntry ?? null)),
  );
  SwapEntry.findById.mockImplementation(() => chain(storedEntry));
  SwapEntry.create.mockImplementation(async (doc) => ({
    ...doc,
    _id: ENTRY_ID,
    toObject: () => ({ ...doc, _id: ENTRY_ID }),
  }));
  SwapEntry.updateOne.mockResolvedValue({ modifiedCount: 1 });
  SwapEntry.countDocuments.mockResolvedValue(0);
  SwapMatch.findById.mockReturnValue(chain(pendingMatch()));
  runMatching.mockResolvedValue({ created: 0, completed: 0, closed: 0 });
  expireDueMatches.mockResolvedValue(0);
  getSwapDestinations.mockResolvedValue({
    term: { _id: TERM_ID },
    currentGroup: { templateId: T1, groupNumber: 1, sessions: [] },
    destinations: [
      { templateId: T2, groupNumber: 2, major: 'MET', semester: 5, sessions: [] },
      { templateId: T4, groupNumber: 4, major: 'MET', semester: 5, sessions: [] },
    ],
  });
});

describe('GET /api/swap-market/eligible-groups (SM-01)', () => {
  it('needs a login and the normal student role', async () => {
    expect((await request(app).get(`${BASE}/eligible-groups?term=${TERM_ID}`)).status).toBe(401);
    const coordinator = loginAs(ROLES.COORDINATOR);
    const res = await request(app)
      .get(`${BASE}/eligible-groups?term=${TERM_ID}`)
      .set('Authorization', coordinator);
    expect(res.status).toBe(403);
  });

  it('rejects a missing or invalid term', async () => {
    const res = await request(app)
      .get(`${BASE}/eligible-groups?term=abc`)
      .set('Authorization', loginAs());
    expect(res.status).toBe(400);
  });

  it('returns the current group, the eligible groups and what blocks joining', async () => {
    SwapRequest.exists.mockResolvedValue({ _id: id(0x700) });
    const res = await request(app)
      .get(`${BASE}/eligible-groups?term=${TERM_ID}`)
      .set('Authorization', loginAs());
    expect(res.status).toBe(200);
    expect(res.body.data.currentGroup.groupNumber).toBe(1);
    expect(res.body.data.destinations.map((g) => g.groupNumber)).toEqual([2, 4]);
    expect(res.body.data).toMatchObject({
      deadlinePassed: false,
      scheduleProcessed: true,
      hasOpenSwapRequest: true,
      activeEntryId: null,
    });
  });
});

describe('POST /api/swap-market/entries (SM-01)', () => {
  const join = (body) =>
    request(app).post(`${BASE}/entries`).set('Authorization', loginAs()).send(body);
  const body = {
    term: String(TERM_ID),
    preferences: [{ templateId: String(T4), autoAccept: true }, { templateId: String(T2) }],
  };

  it('joins with the groups ranked in list order and runs matching at once', async () => {
    storedEntry = searchingEntry({
      preferences: [
        { template: T4, groupNumber: 4, rank: 1, autoAccept: true },
        { template: T2, groupNumber: 2, rank: 2, autoAccept: false },
      ],
    });
    const res = await join(body);
    expect(res.status).toBe(201);
    const created = SwapEntry.create.mock.calls[0][0];
    expect(created).toMatchObject({
      student: STUDENT_ID,
      fromTemplate: T1,
      fromGroup: 1,
      status: 'searching',
    });
    expect(created.preferences).toEqual([
      { template: T4, groupNumber: 4, rank: 1, autoAccept: true },
      { template: T2, groupNumber: 2, rank: 2, autoAccept: false },
    ]);
    expect(created.history[0].event).toBe('joined');
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(runMatching).toHaveBeenCalledWith(TERM_ID, expect.any(Object));
    expect(res.body.data.displayStatus).toBe('searching');
    expect(res.body.data.preferences.map((p) => p.groupNumber)).toEqual([4, 2]);
    expect(res.body.data.demand).toEqual({ wantMyGroup: 0, inGroupsIWant: 0 });
  });

  it('shows Match found when matching put the new entry on hold', async () => {
    storedEntry = onHoldEntry();
    const res = await join(body);
    expect(res.status).toBe(201);
    expect(res.body.data.displayStatus).toBe('match_found');
    expect(res.body.data.currentMatch).toMatchObject({
      type: 'cycle3',
      toGroup: 2,
      rank: 1,
      membersCount: 3,
      confirmedCount: 1,
    });
    // Other members stay anonymous.
    expect(JSON.stringify(res.body.data.currentMatch)).not.toContain(String(id(0x502)));
  });

  it('keeps the entry when matching fails', async () => {
    runMatching.mockRejectedValue(new Error('boom'));
    const res = await join(body);
    expect(res.status).toBe(201);
  });

  it('is refused after the swap deadline (403)', async () => {
    Term.findById.mockReturnValue(chain(term(-HOUR)));
    const res = await join(body);
    expect(res.status).toBe(403);
    expect(SwapEntry.create).not.toHaveBeenCalled();
  });

  it('is refused with an open swap request (409)', async () => {
    SwapRequest.exists.mockResolvedValue({ _id: id(0x700) });
    const res = await join(body);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/open swap request/);
  });

  it('is refused with an active entry in the term (409), also when a parallel join wins', async () => {
    activeEntry = searchingEntry();
    expect((await join(body)).status).toBe(409);
    activeEntry = null;
    SwapEntry.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    expect((await join(body)).status).toBe(409);
  });

  it('is refused while the schedule is not processed (409)', async () => {
    Schedule.findOne.mockReturnValue(chain({ status: 'assigned', template: T1, groupNumber: 1 }));
    expect((await join(body)).status).toBe(409);
  });

  it('rejects a group that is not an eligible destination (400)', async () => {
    const res = await join({ term: String(TERM_ID), preferences: [{ templateId: String(OTHER) }] });
    expect(res.status).toBe(400);
    expect(res.body.details?.[0]?.path ?? res.body.errors?.[0]?.path).toBe('preferences');
  });

  it('validates the list: 1 to 3 different groups', async () => {
    expect((await join({ term: String(TERM_ID), preferences: [] })).status).toBe(400);
    const four = [T1, T2, T4, OTHER].map((t) => ({ templateId: String(t) }));
    expect((await join({ term: String(TERM_ID), preferences: four })).status).toBe(400);
    const twice = [{ templateId: String(T2) }, { templateId: String(T2) }];
    expect((await join({ term: String(TERM_ID), preferences: twice })).status).toBe(400);
  });
});

describe('PATCH /api/swap-market/entries/me (SM-02)', () => {
  const edit = (preferences) =>
    request(app)
      .patch(`${BASE}/entries/me`)
      .set('Authorization', loginAs())
      .send({ preferences });

  it('replaces the ranked groups of a searching entry and reruns matching', async () => {
    activeEntry = searchingEntry();
    const res = await edit([{ templateId: String(T2), autoAccept: true }]);
    expect(res.status).toBe(200);
    const [filter, update] = SwapEntry.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: ENTRY_ID, status: 'searching' });
    expect(update.$set.preferences).toEqual([
      { template: T2, groupNumber: 2, rank: 1, autoAccept: true },
    ]);
    expect(update.$push.history.event).toBe('edited');
    expect(runMatching).toHaveBeenCalled();
  });

  it('only allows withdrawing while on hold (409)', async () => {
    activeEntry = onHoldEntry();
    const res = await edit([{ templateId: String(T2) }]);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/only withdraw/);
  });

  it('answers 404 without an active entry', async () => {
    expect((await edit([{ templateId: String(T2) }])).status).toBe(404);
  });
});

describe('POST /api/swap-market/entries/me/withdraw (SM-02)', () => {
  const withdraw = () =>
    request(app).post(`${BASE}/entries/me/withdraw`).set('Authorization', loginAs());

  it('withdraws a searching entry at once', async () => {
    activeEntry = searchingEntry();
    storedEntry = searchingEntry({
      status: 'withdrawn',
      history: [
        ...searchingEntry().history,
        { event: 'withdrawn', at: new Date(), match: null, note: '' },
      ],
    });
    const res = await withdraw();
    expect(res.status).toBe(200);
    expect(SwapEntry.updateOne.mock.calls[0][1].$set.status).toBe('withdrawn');
    expect(declineMatch).not.toHaveBeenCalled();
    expect(res.body.data.displayStatus).toBe('withdrawn');
  });

  it('cancels the pending match for everyone when on hold', async () => {
    activeEntry = onHoldEntry();
    declineMatch.mockResolvedValue({ matchStatus: 'cancelled', entryStatus: 'withdrawn' });
    const res = await withdraw();
    expect(res.status).toBe(200);
    expect(declineMatch).toHaveBeenCalledWith(
      expect.objectContaining({ _id: USER_ID }),
      MATCH_ID,
      { withdraw: true },
      expect.any(Date),
    );
  });
});

describe('GET /api/swap-market/entries/me (SM-07)', () => {
  const mine = () => request(app).get(`${BASE}/entries/me`).set('Authorization', loginAs());

  it('returns null when the student never joined', async () => {
    const res = await mine();
    expect(res.status).toBe(200);
    expect(res.body.data).toBeNull();
    expect(expireDueMatches).toHaveBeenCalled();
  });

  it('shows the demand counts while searching', async () => {
    activeEntry = searchingEntry();
    SwapEntry.countDocuments.mockResolvedValueOnce(2).mockResolvedValueOnce(3);
    const res = await mine();
    expect(res.body.data.demand).toEqual({ wantMyGroup: 2, inGroupsIWant: 3 });
    expect(res.body.data.history[0].event).toBe('joined');
    const [wantFilter, inFilter] = SwapEntry.countDocuments.mock.calls.map((c) => c[0]);
    expect(wantFilter['preferences.template']).toEqual(T1);
    expect(inFilter.fromTemplate.$in).toEqual([T2, T4]);
  });

  it('shows Waiting for others once the student confirmed', async () => {
    activeEntry = onHoldEntry();
    SwapMatch.findById.mockReturnValue(chain(pendingMatch(true)));
    const res = await mine();
    expect(res.body.data.displayStatus).toBe('waiting_for_others');
    expect(res.body.data.demand).toBeNull();
  });

  it('expires an active entry once the swap deadline passed', async () => {
    Term.findById.mockReturnValue(chain(term(-HOUR)));
    activeEntry = searchingEntry();
    storedEntry = searchingEntry({ status: 'expired' });
    const res = await mine();
    expect(expireTermEntries).toHaveBeenCalled();
    expect(res.body.data.displayStatus).toBe('expired');
  });
});

describe('match routes (SM-04)', () => {
  it('shows one of my matches', async () => {
    getMyMatch.mockResolvedValue({ _id: MATCH_ID, status: 'pending' });
    const res = await request(app)
      .get(`${BASE}/matches/${MATCH_ID}`)
      .set('Authorization', loginAs());
    expect(res.status).toBe(200);
    expect(getMyMatch).toHaveBeenCalledWith(expect.objectContaining({ _id: USER_ID }), String(MATCH_ID));
  });

  it('rejects an invalid match id', async () => {
    const res = await request(app).get(`${BASE}/matches/nope`).set('Authorization', loginAs());
    expect(res.status).toBe(400);
  });

  it('confirms my part', async () => {
    confirmMatch.mockResolvedValue({ _id: MATCH_ID, status: 'completed' });
    const res = await request(app)
      .post(`${BASE}/matches/${MATCH_ID}/confirm`)
      .set('Authorization', loginAs());
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('completed');
  });

  it('declines, keeping me in the marketplace when asked', async () => {
    declineMatch.mockResolvedValue({ matchStatus: 'cancelled', entryStatus: 'searching' });
    const res = await request(app)
      .post(`${BASE}/matches/${MATCH_ID}/decline`)
      .set('Authorization', loginAs())
      .send({ keepSearching: true });
    expect(res.status).toBe(200);
    expect(declineMatch).toHaveBeenCalledWith(expect.anything(), String(MATCH_ID), {
      keepSearching: true,
    });
  });

  it('declines without a body (leaves the marketplace)', async () => {
    declineMatch.mockResolvedValue({ matchStatus: 'cancelled', entryStatus: 'withdrawn' });
    const res = await request(app)
      .post(`${BASE}/matches/${MATCH_ID}/decline`)
      .set('Authorization', loginAs());
    expect(res.status).toBe(200);
    expect(declineMatch.mock.calls[0][2]).toEqual({ keepSearching: false });
  });
});

describe('displayStatus (rule 11)', () => {
  it('tells a system-closed entry (cancelled) from one the student withdrew', () => {
    const closed = searchingEntry({
      status: 'withdrawn',
      history: [{ event: 'withdrawn', at: new Date(), note: 'Your group changed' }],
    });
    const own = searchingEntry({
      status: 'withdrawn',
      history: [{ event: 'withdrawn', at: new Date(), note: '' }],
    });
    expect(displayStatus(closed)).toBe('cancelled');
    expect(displayStatus(own)).toBe('withdrawn');
    expect(displayStatus(searchingEntry({ status: 'completed' }))).toBe('completed');
  });
});
