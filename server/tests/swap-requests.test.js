import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import Schedule from '../src/models/Schedule.js';
import SwapRequest from '../src/models/SwapRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { getSwapDestinations } from '../src/services/swapDestination.service.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { expireIfDue, isPastDeadline } from '../src/services/swapRequest.service.js';
import swapRule from '../src/services/workflowRules/swap.rule.js';

// REQ-035: submit a whole-schedule swap request. The models and the helpers are mocked, so no database is needed.
// The destinations rule itself (REQ-034) is mocked here: this file checks that the request uses its answer.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { find: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/SwapRequest.js', () => ({
  default: {
    find: vi.fn(),
    findById: vi.fn(),
    findOne: vi.fn(),
    exists: vi.fn(),
    create: vi.fn(),
    updateOne: vi.fn(),
  },
}));
vi.mock('../src/services/swapDestination.service.js', () => ({ getSwapDestinations: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const BASE = '/api/swap-requests';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const TERM_ID = id(0x101);
const SCHEDULE_ID = id(0x601);
const REQUEST_ID = id(0x701);
const HOUR = 60 * 60 * 1000;
const ALREADY_OPEN = 'You already have an open swap request. You can have only one at a time';

// A query chain whose select/sort return itself and whose lean() resolves to `value`.
const chain = (value) => {
  const query = { select: () => query, sort: () => query, lean: async () => value };
  return query;
};

const term = (deadlineOffsetMs) => ({
  _id: TERM_ID,
  academicYear: '2026/2027',
  season: 'Winter',
  swapDeadline: new Date(Date.now() + deadlineOffsetMs),
});

// Sets the logged-in user's role for the next requests.
const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@student.guc.edu.eg', fullName: 'X', role })}`;
};

// The default world: an open swap window, a processed schedule in group 1 and groups 2 and 3 as destinations.
beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID }));
  Student.findById.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID }));
  Term.find.mockReturnValue(chain([]));
  Term.findById.mockReturnValue(chain(term(24 * HOUR)));
  Schedule.findOne.mockReturnValue(
    chain({ _id: SCHEDULE_ID, status: 'processed', groupNumber: 1 }),
  );
  SwapRequest.find.mockReturnValue(chain([]));
  SwapRequest.findOne.mockReturnValue(chain(null));
  SwapRequest.exists.mockResolvedValue(null);
  SwapRequest.create.mockImplementation(async (doc) => ({
    _id: REQUEST_ID,
    createdAt: new Date(),
    ...doc,
  }));
  getSwapDestinations.mockResolvedValue({
    currentGroup: { groupNumber: 1, courseCodes: ['CSEN 601', 'CSEN 602'] },
    destinations: [{ groupNumber: 2 }, { groupNumber: 3 }],
  });
});

const submit = (auth, body) => request(app).post(BASE).set('Authorization', auth).send(body);

describe('POST /api/swap-requests (REQ-035)', () => {
  it('creates an open request from the processed schedule and notifies the student', async () => {
    const auth = loginAs(ROLES.NORMAL_STUDENT);
    const res = await submit(auth, { term: String(TERM_ID), desiredGroups: [3, 2] });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ fromGroup: 1, desiredGroups: [2, 3], status: 'open' });
    expect(SwapRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        student: STUDENT_ID,
        schedule: SCHEDULE_ID,
        fromGroup: 1,
        desiredGroups: [2, 3],
        courseCodes: ['CSEN 601', 'CSEN 602'],
        status: 'open',
        history: [expect.objectContaining({ status: 'open', by: USER_ID })],
      }),
    );
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith(
      'swap.requested',
      expect.objectContaining({ users: [USER_ID], requestId: REQUEST_ID, desiredGroups: '2, 3' }),
    );
  });

  it('ignores a fromGroup or courseCodes sent by the student', async () => {
    const auth = loginAs(ROLES.NORMAL_STUDENT);
    const res = await submit(auth, {
      term: String(TERM_ID),
      desiredGroups: [2],
      fromGroup: 9,
      courseCodes: ['FAKE 100'],
    });
    expect(res.status).toBe(201);
    expect(SwapRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({ fromGroup: 1, courseCodes: ['CSEN 601', 'CSEN 602'] }),
    );
  });

  it('refuses a request after the swap deadline (403) and saves nothing', async () => {
    Term.findById.mockReturnValue(chain(term(-HOUR)));
    const auth = loginAs(ROLES.NORMAL_STUDENT);
    const res = await submit(auth, { term: String(TERM_ID), desiredGroups: [2] });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('The swap deadline for 2026/2027 Winter has passed');
    expect(SwapRequest.create).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown term', async () => {
    Term.findById.mockReturnValue(chain(null));
    const res = await submit(loginAs(ROLES.NORMAL_STUDENT), {
      term: String(TERM_ID),
      desiredGroups: [2],
    });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Term not found');
  });

  it('answers 404 when the student has no schedule in the term', async () => {
    Schedule.findOne.mockReturnValue(chain(null));
    const res = await submit(loginAs(ROLES.NORMAL_STUDENT), {
      term: String(TERM_ID),
      desiredGroups: [2],
    });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('You do not have a standard schedule in this term');
  });

  it('answers 409 when the schedule is not processed', async () => {
    Schedule.findOne.mockReturnValue(chain({ _id: SCHEDULE_ID, status: 'draft', groupNumber: 1 }));
    const res = await submit(loginAs(ROLES.NORMAL_STUDENT), {
      term: String(TERM_ID),
      desiredGroups: [2],
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Your schedule in this term is not processed yet');
  });

  it('allows only one active request, in any term (409)', async () => {
    SwapRequest.exists.mockResolvedValue({ _id: REQUEST_ID });
    const res = await submit(loginAs(ROLES.NORMAL_STUDENT), {
      term: String(TERM_ID),
      desiredGroups: [2],
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(ALREADY_OPEN);
    // The check is not limited to the term: an open request elsewhere also blocks a new one.
    expect(SwapRequest.exists).toHaveBeenCalledWith({ student: STUDENT_ID, status: 'open' });
    expect(SwapRequest.create).not.toHaveBeenCalled();
  });

  it('turns a lost race on the unique open index into 409', async () => {
    SwapRequest.create.mockRejectedValue(
      Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
    );
    const res = await submit(loginAs(ROLES.NORMAL_STUDENT), {
      term: String(TERM_ID),
      desiredGroups: [2],
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(ALREADY_OPEN);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('refuses groups that are not eligible destinations (400 with a field message)', async () => {
    const res = await submit(loginAs(ROLES.NORMAL_STUDENT), {
      term: String(TERM_ID),
      desiredGroups: [2, 4, 5],
    });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      {
        path: 'desiredGroups',
        message: 'Groups 4, 5 are not eligible destinations for your schedule',
      },
    ]);
    expect(SwapRequest.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ desiredGroups: [2] }, 'term', 'Term is not a valid id'],
    [{ term: 'abc', desiredGroups: [2] }, 'term', 'Term is not a valid id'],
    [{ term: String(TERM_ID) }, 'desiredGroups', 'Choose at least one desired group'],
    [
      { term: String(TERM_ID), desiredGroups: [] },
      'desiredGroups',
      'Choose at least one desired group',
    ],
    [
      { term: String(TERM_ID), desiredGroups: [2, 2] },
      'desiredGroups.1',
      'Each desired group can be chosen only once',
    ],
    [
      { term: String(TERM_ID), desiredGroups: [0] },
      'desiredGroups.0',
      'Each desired group must be a whole number of 1 or more',
    ],
    [
      { term: String(TERM_ID), desiredGroups: [1.5] },
      'desiredGroups.0',
      'Each desired group must be a whole number of 1 or more',
    ],
  ])('validates the body (400): %j', async (body, path, message) => {
    const res = await submit(loginAs(ROLES.NORMAL_STUDENT), body);
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({ path, message });
    expect(SwapRequest.create).not.toHaveBeenCalled();
  });

  it('needs a login (401)', async () => {
    const res = await request(app)
      .post(BASE)
      .send({ term: String(TERM_ID), desiredGroups: [2] });
    expect(res.status).toBe(401);
  });

  it.each([ROLES.ADVISING_STUDENT, ROLES.COORDINATOR, ROLES.ADVISOR, ROLES.ADMINISTRATOR])(
    'is only for normal students (403 for %s)',
    async (role) => {
      const res = await submit(loginAs(role), { term: String(TERM_ID), desiredGroups: [2] });
      expect(res.status).toBe(403);
    },
  );
});

describe('GET /api/swap-requests/current (REQ-035)', () => {
  it('returns the term, the deadline state and no request', async () => {
    const res = await request(app)
      .get(`${BASE}/current`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ deadlinePassed: false, request: null });
    expect(res.body.data.term).toMatchObject({ academicYear: '2026/2027', season: 'Winter' });
  });

  it('returns the open request of the term', async () => {
    SwapRequest.findOne.mockReturnValue(
      chain({
        _id: REQUEST_ID,
        term: TERM_ID,
        fromGroup: 1,
        desiredGroups: [2],
        courseCodes: ['CSEN 601'],
        status: 'open',
      }),
    );
    const res = await request(app)
      .get(`${BASE}/current`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({
      fromGroup: 1,
      desiredGroups: [2],
      status: 'open',
      term: { academicYear: '2026/2027', season: 'Winter' },
    });
    expect(SwapRequest.findOne).toHaveBeenCalledWith({ student: STUDENT_ID, status: 'open' });
  });

  it('returns an open request of another term with that term', async () => {
    const OTHER_TERM = id(0x102);
    SwapRequest.findOne.mockReturnValue(
      chain({
        _id: REQUEST_ID,
        term: OTHER_TERM,
        fromGroup: 2,
        desiredGroups: [1],
        status: 'open',
      }),
    );
    Term.findById
      .mockReturnValueOnce(chain(term(24 * HOUR)))
      .mockReturnValueOnce(
        chain({ _id: OTHER_TERM, academicYear: '2025/2026', season: 'Spring', swapDeadline: null }),
      );
    const res = await request(app)
      .get(`${BASE}/current`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.term).toMatchObject({ academicYear: '2026/2027' });
    expect(res.body.data.request.term).toMatchObject({
      academicYear: '2025/2026',
      season: 'Spring',
    });
  });

  it('says when the deadline has passed', async () => {
    Term.findById.mockReturnValue(chain(term(-HOUR)));
    const res = await request(app)
      .get(`${BASE}/current`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.data.deadlinePassed).toBe(true);
  });

  it('validates the term id (400) and the role (403)', async () => {
    const bad = await request(app)
      .get(`${BASE}/current`)
      .query({ term: 'nope' })
      .set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(bad.status).toBe(400);
    const wrongRole = await request(app)
      .get(`${BASE}/current`)
      .query({ term: String(TERM_ID) })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    expect(wrongRole.status).toBe(403);
  });
});

describe('POST /api/swap-requests/:id/withdraw (REQ-039)', () => {
  const withdraw = (auth, requestId = String(REQUEST_ID)) =>
    request(app).post(`${BASE}/${requestId}/withdraw`).set('Authorization', auth);

  beforeEach(() => {
    SwapRequest.findById.mockReturnValue(
      chain({ _id: REQUEST_ID, student: STUDENT_ID, status: 'open' }),
    );
    SwapRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });
  });

  it('withdraws the student own open request and derives the status again', async () => {
    const res = await withdraw(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'withdrawn' });
    expect(SwapRequest.updateOne).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'open' },
      {
        $set: { status: 'withdrawn' },
        $push: { history: expect.objectContaining({ status: 'withdrawn', by: USER_ID }) },
      },
    );
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it.each(['completed', 'withdrawn', 'expired'])(
    'refuses a %s request (409) and changes nothing',
    async (status) => {
      SwapRequest.findById.mockReturnValue(chain({ _id: REQUEST_ID, student: STUDENT_ID, status }));
      const res = await withdraw(loginAs(ROLES.NORMAL_STUDENT));
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(`This swap request is ${status} and cannot be withdrawn`);
      expect(SwapRequest.updateOne).not.toHaveBeenCalled();
    },
  );

  it('answers 409 when the request stops being open meanwhile (completed at the same moment)', async () => {
    SwapRequest.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await withdraw(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This swap request is no longer open and cannot be withdrawn');
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
  });

  it("answers 404 for another student's request or an unknown one, so requesters stay anonymous", async () => {
    SwapRequest.findById.mockReturnValue(
      chain({ _id: REQUEST_ID, student: id(0x599), status: 'open' }),
    );
    expect((await withdraw(loginAs(ROLES.NORMAL_STUDENT))).status).toBe(404);
    SwapRequest.findById.mockReturnValue(chain(null));
    expect((await withdraw(loginAs(ROLES.NORMAL_STUDENT))).status).toBe(404);
    expect(SwapRequest.updateOne).not.toHaveBeenCalled();
  });

  it('expires the student overdue requests first, so a request past its deadline cannot be withdrawn', async () => {
    Term.find.mockReturnValue(chain([{ _id: TERM_ID }]));
    SwapRequest.find.mockReturnValue(chain([]));
    await withdraw(loginAs(ROLES.NORMAL_STUDENT));
    expect(SwapRequest.find).toHaveBeenCalledWith(
      expect.objectContaining({ student: STUDENT_ID, status: 'open' }),
    );
  });

  it('validates the id (400), needs a login (401) and is only for normal students (403)', async () => {
    expect((await withdraw(loginAs(ROLES.NORMAL_STUDENT), 'abc')).status).toBe(400);
    expect((await request(app).post(`${BASE}/${REQUEST_ID}/withdraw`)).status).toBe(401);
    for (const role of [
      ROLES.ADVISING_STUDENT,
      ROLES.COORDINATOR,
      ROLES.ADVISOR,
      ROLES.ADMINISTRATOR,
    ]) {
      expect((await withdraw(loginAs(role))).status).toBe(403);
    }
  });
});

describe('expireIfDue (decision 13)', () => {
  it('expires an open request of a term whose deadline passed, then updates and notifies the student', async () => {
    Term.find.mockReturnValue(chain([{ _id: TERM_ID }]));
    SwapRequest.find.mockReturnValue(chain([{ _id: REQUEST_ID, student: STUDENT_ID }]));
    SwapRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });

    const count = await expireIfDue({ student: STUDENT_ID });

    expect(count).toBe(1);
    expect(SwapRequest.updateOne).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'open' },
      expect.objectContaining({
        $set: { status: 'expired' },
        $push: { history: expect.objectContaining({ status: 'expired', by: null }) },
      }),
    );
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith(
      'swap.expired',
      expect.objectContaining({ users: [USER_ID] }),
    );
  });

  it('leaves a request that changed meanwhile alone', async () => {
    Term.find.mockReturnValue(chain([{ _id: TERM_ID }]));
    SwapRequest.find.mockReturnValue(chain([{ _id: REQUEST_ID, student: STUDENT_ID }]));
    SwapRequest.updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect(await expireIfDue()).toBe(0);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('does nothing while no deadline has passed', async () => {
    expect(await expireIfDue()).toBe(0);
    expect(SwapRequest.find).not.toHaveBeenCalled();
  });
});

describe('isPastDeadline', () => {
  it('accepts a request exactly at the deadline and refuses one after it', () => {
    const deadline = new Date('2026-11-10T12:00:00.000Z');
    expect(isPastDeadline(deadline, new Date('2026-11-10T12:00:00.000Z'))).toBe(false);
    expect(isPastDeadline(deadline, new Date('2026-11-10T12:00:00.001Z'))).toBe(true);
  });
});

describe('swap.rule.js', () => {
  const student = { _id: STUDENT_ID };

  it('shows an open request as Swap Request Open, waiting on its review', async () => {
    SwapRequest.find.mockReturnValue(chain([{ status: 'open', term: TERM_ID }]));
    expect(await swapRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toEqual({
      workflowStatus: 'Swap Request Open',
      blockingStep: 'Swap request awaiting review',
    });
  });

  it.each([
    ['completed', 'Swap Completed'],
    ['withdrawn', 'Swap Withdrawn'],
    ['expired', 'Swap Expired'],
  ])('shows the latest %s request of the current term', async (status, workflowStatus) => {
    SwapRequest.find.mockReturnValue(chain([{ status, term: TERM_ID }]));
    Schedule.findOne.mockReturnValue(chain({ term: TERM_ID }));
    expect(await swapRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toEqual({
      workflowStatus,
      blockingStep: null,
    });
  });

  it('does not apply to a request from an earlier term, to no requests, or to advising students', async () => {
    SwapRequest.find.mockReturnValue(chain([{ status: 'completed', term: id(0x199) }]));
    Schedule.findOne.mockReturnValue(chain({ term: TERM_ID }));
    expect(await swapRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toBeNull();

    SwapRequest.find.mockReturnValue(chain([]));
    expect(await swapRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toBeNull();

    expect(await swapRule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).toBeNull();
  });
});
