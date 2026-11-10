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
vi.mock('../src/models/Student.js', () => ({
  default: { findOne: vi.fn(), findById: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/Term.js', () => ({ default: { find: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({
  default: { findOne: vi.fn(), find: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/SwapRequest.js', () => ({
  default: {
    countDocuments: vi.fn(),
    findById: vi.fn(),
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
// docs/SERVER_HELPERS.md: in tests the transaction helper just calls the function.
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const BASE = '/api/swap-requests';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const TERM_ID = id(0x101);
const SCHEDULE_ID = id(0x601);
const REQUEST_ID = id(0x701);
const HOUR = 60 * 60 * 1000;
const ALREADY_OPEN = 'You already have an open swap request. You can have only one at a time';

// A query chain whose select/sort/skip/limit return itself and whose lean() resolves to `value`.
const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    lean: async () => value,
  };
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

describe('GET /api/swap-requests/eligible (REQ-036)', () => {
  const T2 = id(0x302);
  const T3 = id(0x303);
  const REQUESTER = id(0x502);
  const SESSIONS = [
    {
      courseCode: 'CSEN 601',
      slotType: 'lecture',
      day: 'Sunday',
      startTime: '08:15',
      endTime: '09:45',
      room: 'H1',
    },
  ];
  const list = (auth, query = { term: String(TERM_ID) }) =>
    request(app).get(`${BASE}/eligible`).query(query).set('Authorization', auth);

  // The viewer is in group 1; groups 2 and 3 have the same courses; one student of group 2 asked for groups 1 and 3.
  beforeEach(() => {
    getSwapDestinations.mockResolvedValue({
      currentGroup: {
        templateId: id(0x301),
        groupNumber: 1,
        courseCodes: ['CSEN 601', 'CSEN 602'],
      },
      destinations: [
        { templateId: T2, groupNumber: 2, major: 'CS', semester: 6, sessions: SESSIONS },
        { templateId: T3, groupNumber: 3, major: 'CS', semester: 6, sessions: [] },
      ],
    });
    Schedule.find.mockReturnValue(chain([{ student: REQUESTER, template: T2, groupNumber: 2 }]));
    SwapRequest.find.mockReturnValue(
      chain([
        {
          _id: REQUEST_ID,
          student: REQUESTER,
          desiredGroups: [1, 3],
          courseCodes: ['CSEN 601', 'CSEN 602'],
          createdAt: new Date('2026-11-01T10:00:00Z'),
        },
      ]),
    );
    SwapRequest.countDocuments.mockResolvedValue(1);
  });

  it('lists the requester group, complete schedule and desired groups, without the requester identity', async () => {
    const res = await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    const [item] = res.body.data.items;
    expect(item).toMatchObject({
      desiredGroups: [1, 3],
      requesterGroup: { groupNumber: 2, major: 'CS', semester: 6, sessions: SESSIONS },
    });
    expect(item).not.toHaveProperty('student');
    expect(JSON.stringify(res.body)).not.toContain(String(REQUESTER));
  });

  it('asks only for open requests of the term that want the viewer group and have exactly the same courses', async () => {
    await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(Schedule.find).toHaveBeenCalledWith({
      term: String(TERM_ID),
      status: 'processed',
      template: { $in: [T2, T3] },
    });
    expect(SwapRequest.find).toHaveBeenCalledWith({
      term: String(TERM_ID),
      status: 'open',
      student: { $in: [REQUESTER], $ne: STUDENT_ID },
      desiredGroups: 1,
      courseCodes: ['CSEN 601', 'CSEN 602'],
    });
  });

  it('returns an empty page without searching when no processed student is in a matching group', async () => {
    Schedule.find.mockReturnValue(chain([]));
    const res = await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
    expect(SwapRequest.find).not.toHaveBeenCalled();
  });

  it('passes the page and limit through parsePage', async () => {
    SwapRequest.countDocuments.mockResolvedValue(7);
    const res = await list(loginAs(ROLES.NORMAL_STUDENT), {
      term: String(TERM_ID),
      page: 2,
      limit: 5,
    });
    expect(res.body.data.meta).toEqual({ page: 2, limit: 5, total: 7, pages: 2 });
  });

  it('requires a processed schedule of the viewer in the term (404, 409)', async () => {
    Schedule.findOne.mockReturnValue(chain(null));
    const none = await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(none.status).toBe(404);
    Schedule.findOne.mockReturnValue(chain({ _id: SCHEDULE_ID, status: 'draft', groupNumber: 1 }));
    const notProcessed = await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(notProcessed.status).toBe(409);
    expect(notProcessed.body.message).toBe('Your schedule in this term is not processed yet');
  });

  it('answers 404 for an unknown term and 400 for a bad term id or page', async () => {
    Term.findById.mockReturnValue(chain(null));
    expect((await list(loginAs(ROLES.NORMAL_STUDENT))).status).toBe(404);
    expect((await list(loginAs(ROLES.NORMAL_STUDENT), { term: 'abc' })).status).toBe(400);
    expect(
      (await list(loginAs(ROLES.NORMAL_STUDENT), { term: String(TERM_ID), page: 0 })).status,
    ).toBe(400);
  });

  it('needs a login (401) and is only for normal students (403)', async () => {
    const anonymous = await request(app)
      .get(`${BASE}/eligible`)
      .query({ term: String(TERM_ID) });
    expect(anonymous.status).toBe(401);
    for (const role of [
      ROLES.ADVISING_STUDENT,
      ROLES.COORDINATOR,
      ROLES.ADVISOR,
      ROLES.ADMINISTRATOR,
    ]) {
      expect((await list(loginAs(role))).status).toBe(403);
    }
  });

  it('expires the overdue requests of the term before listing', async () => {
    Term.find.mockReturnValue(chain([{ _id: TERM_ID }]));
    SwapRequest.find
      .mockReturnValueOnce(chain([])) // expiry: nothing overdue
      .mockReturnValue(chain([]));
    await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(SwapRequest.find).toHaveBeenNthCalledWith(1, {
      status: 'open',
      term: { $in: [TERM_ID] },
    });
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

  it('with { term } expires only that term, and only when its deadline passed', async () => {
    const OTHER_TERM = id(0x102);
    Term.find.mockReturnValue(chain([{ _id: TERM_ID }, { _id: OTHER_TERM }]));
    await expireIfDue({ term: OTHER_TERM });
    expect(SwapRequest.find).toHaveBeenCalledWith({ status: 'open', term: { $in: [OTHER_TERM] } });

    SwapRequest.find.mockClear();
    Term.find.mockReturnValue(chain([{ _id: OTHER_TERM }]));
    expect(await expireIfDue({ term: TERM_ID })).toBe(0);
    expect(SwapRequest.find).not.toHaveBeenCalled();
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

describe('POST /api/swap-requests/:id/complete (REQ-037)', () => {
  const REQUESTER = id(0x502);
  const REQUESTER_USER = id(0x902);
  const MY_SCHEDULE = {
    _id: SCHEDULE_ID,
    status: 'processed',
    groupNumber: 2,
    template: id(0x302),
  };
  const THEIR_SCHEDULE = {
    _id: id(0x602),
    status: 'processed',
    groupNumber: 1,
    template: id(0x301),
  };
  const OPEN_REQUEST = {
    _id: REQUEST_ID,
    student: REQUESTER,
    term: TERM_ID,
    fromGroup: 1,
    desiredGroups: [2],
    courseCodes: ['CSEN 601', 'CSEN 602'],
    status: 'open',
  };
  const complete = (auth, requestId = String(REQUEST_ID)) =>
    request(app).post(`${BASE}/${requestId}/complete`).set('Authorization', auth);

  // I am in group 2 (same courses as group 1); a group-1 student asked for group 2.
  beforeEach(() => {
    SwapRequest.findById.mockReturnValue(chain(OPEN_REQUEST));
    Schedule.findOne.mockImplementation((filter) =>
      chain(String(filter.student) === String(STUDENT_ID) ? MY_SCHEDULE : THEIR_SCHEDULE),
    );
    getSwapDestinations.mockResolvedValue({
      currentGroup: {
        templateId: MY_SCHEDULE.template,
        groupNumber: 2,
        courseCodes: ['CSEN 601', 'CSEN 602'],
      },
      destinations: [{ templateId: THEIR_SCHEDULE.template, groupNumber: 1 }],
    });
    SwapRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });
    Schedule.updateOne.mockResolvedValue({ modifiedCount: 1 });
    Student.updateOne.mockResolvedValue({ modifiedCount: 1 });
    Student.findById.mockReturnValue(chain({ _id: REQUESTER, user: REQUESTER_USER }));
  });

  it("closes the completer's own open request in this term, in the same transaction", async () => {
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.data).toMatchObject({ status: 'completed', closedOwnRequest: true });
    expect(SwapRequest.updateOne).toHaveBeenCalledWith(
      { student: STUDENT_ID, term: TERM_ID, status: 'open' },
      {
        $set: expect.objectContaining({ status: 'withdrawn' }),
        $push: {
          history: expect.objectContaining({
            status: 'withdrawn',
            by: USER_ID,
            note: 'Closed automatically because you completed another swap request',
          }),
        },
      },
      { session: null, timestamps: false },
    );
    // The swap and the closed request carry the same time, so the status rule can prefer the swap.
    const claimSet = SwapRequest.updateOne.mock.calls[0][1].$set;
    const closeSet = SwapRequest.updateOne.mock.calls[1][1].$set;
    expect(closeSet.updatedAt).toEqual(claimSet.updatedAt);
  });

  it('says no own request was closed when the completer had none', async () => {
    SwapRequest.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 }) // the claim
      .mockResolvedValueOnce({ modifiedCount: 0 }); // no own open request
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.closedOwnRequest).toBe(false);
  });

  it('swaps the two groups and templates, completes the request and notifies the requester', async () => {
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'completed', newGroup: 1 });

    expect(SwapRequest.updateOne).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'open' },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'completed', completedBy: STUDENT_ID }),
        $push: { history: expect.objectContaining({ status: 'completed', by: USER_ID }) },
      }),
      { session: null, timestamps: false },
    );
    // The requester's schedule takes my group and template, mine takes theirs; each only if unchanged.
    expect(Schedule.updateOne).toHaveBeenCalledWith(
      { _id: THEIR_SCHEDULE._id, template: THEIR_SCHEDULE.template, groupNumber: 1 },
      { $set: { template: MY_SCHEDULE.template, groupNumber: 2 } },
      { session: null },
    );
    expect(Schedule.updateOne).toHaveBeenCalledWith(
      { _id: MY_SCHEDULE._id, template: MY_SCHEDULE.template, groupNumber: 2 },
      { $set: { template: THEIR_SCHEDULE.template, groupNumber: 1 } },
      { session: null },
    );
    expect(Student.updateOne).toHaveBeenCalledWith(
      { _id: REQUESTER },
      { $set: { groupNumber: 2 } },
      { session: null },
    );
    expect(Student.updateOne).toHaveBeenCalledWith(
      { _id: STUDENT_ID },
      { $set: { groupNumber: 1 } },
      { session: null },
    );

    expect(recomputeWorkflowState).toHaveBeenCalledWith(REQUESTER);
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith(
      'swap.completed',
      expect.objectContaining({
        users: [REQUESTER_USER],
        actor: USER_ID,
        requestId: REQUEST_ID,
        newGroup: 2,
      }),
    );
  });

  it('lets only the first valid completion succeed (409, nothing else written)', async () => {
    SwapRequest.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This swap request is no longer open');
    expect(Schedule.updateOne).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('aborts when a schedule changed meanwhile (409, no notification)', async () => {
    Schedule.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a request that is not open',
      () => SwapRequest.findById.mockReturnValue(chain({ ...OPEN_REQUEST, status: 'expired' })),
      409,
      'This swap request is no longer open',
    ],
    [
      'your own request',
      () => SwapRequest.findById.mockReturnValue(chain({ ...OPEN_REQUEST, student: STUDENT_ID })),
      409,
      'You cannot complete your own swap request',
    ],
    [
      'a group that is not desired',
      () => SwapRequest.findById.mockReturnValue(chain({ ...OPEN_REQUEST, desiredGroups: [3] })),
      409,
      'Your group is not one of the groups this request asks for',
    ],
    [
      'a requester whose group changed',
      () => SwapRequest.findById.mockReturnValue(chain({ ...OPEN_REQUEST, fromGroup: 3 })),
      409,
      "The requester's group changed after the request was submitted",
    ],
    [
      'different courses (stored set)',
      () =>
        SwapRequest.findById.mockReturnValue(chain({ ...OPEN_REQUEST, courseCodes: ['CSEN 601'] })),
      409,
      'You and the requester do not have exactly the same courses',
    ],
    [
      'different courses (groups)',
      () =>
        getSwapDestinations.mockResolvedValue({
          currentGroup: { courseCodes: ['CSEN 601', 'CSEN 602'] },
          destinations: [],
        }),
      409,
      'You and the requester do not have exactly the same courses',
    ],
    [
      'a schedule that is not processed',
      () =>
        Schedule.findOne.mockImplementation((f) =>
          chain(
            String(f.student) === String(STUDENT_ID)
              ? { ...MY_SCHEDULE, status: 'draft' }
              : THEIR_SCHEDULE,
          ),
        ),
      409,
      'Both schedules must be processed to complete a swap',
    ],
    [
      'no schedule in the term',
      () =>
        Schedule.findOne.mockImplementation((f) =>
          chain(String(f.student) === String(STUDENT_ID) ? null : THEIR_SCHEDULE),
        ),
      409,
      'You do not have a standard schedule in the term of this request',
    ],
    [
      'the deadline has passed',
      () => Term.findById.mockReturnValue(chain(term(-HOUR))),
      403,
      'The swap deadline for 2026/2027 Winter has passed',
    ],
    [
      'an unknown request',
      () => SwapRequest.findById.mockReturnValue(chain(null)),
      404,
      'Swap request not found',
    ],
  ])('refuses %s and changes nothing', async (_label, arrange, status, message) => {
    arrange();
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(status);
    expect(res.body.message).toBe(message);
    expect(SwapRequest.updateOne).not.toHaveBeenCalled();
    expect(Schedule.updateOne).not.toHaveBeenCalled();
  });

  it('validates the id (400), needs a login (401) and is only for normal students (403)', async () => {
    expect((await complete(loginAs(ROLES.NORMAL_STUDENT), 'abc')).status).toBe(400);
    expect((await request(app).post(`${BASE}/${REQUEST_ID}/complete`)).status).toBe(401);
    for (const role of [
      ROLES.ADVISING_STUDENT,
      ROLES.COORDINATOR,
      ROLES.ADVISOR,
      ROLES.ADMINISTRATOR,
    ]) {
      expect((await complete(loginAs(role))).status).toBe(403);
    }
  });
});

describe('swap.rule.js', () => {
  const student = { _id: STUDENT_ID };

  it('shows Swap Completed when the swap and the auto-closed own request have the same time', async () => {
    const at = new Date('2026-11-09T10:00:00Z');
    // Listed withdrawn first on purpose: the tie must still go to the completed swap.
    SwapRequest.find.mockReturnValue(
      chain([
        { status: 'withdrawn', term: TERM_ID, updatedAt: at },
        { status: 'completed', term: TERM_ID, updatedAt: at },
      ]),
    );
    Schedule.findOne.mockReturnValue(chain({ term: TERM_ID }));
    expect(await swapRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toEqual({
      workflowStatus: 'Swap Completed',
      blockingStep: null,
    });
  });

  it('still shows a later withdrawal over an older completed swap', async () => {
    SwapRequest.find.mockReturnValue(
      chain([
        { status: 'completed', term: TERM_ID, updatedAt: new Date('2026-11-01') },
        { status: 'withdrawn', term: TERM_ID, updatedAt: new Date('2026-11-05') },
      ]),
    );
    Schedule.findOne.mockReturnValue(chain({ term: TERM_ID }));
    expect(await swapRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toMatchObject({
      workflowStatus: 'Swap Withdrawn',
    });
  });

  it('counts requests the student completed for someone else (REQ-037)', async () => {
    SwapRequest.find.mockReturnValue(chain([{ status: 'completed', term: TERM_ID }]));
    Schedule.findOne.mockReturnValue(chain({ term: TERM_ID }));
    expect(await swapRule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toEqual({
      workflowStatus: 'Swap Completed',
      blockingStep: null,
    });
    expect(SwapRequest.find).toHaveBeenCalledWith({
      $or: [{ student: STUDENT_ID }, { completedBy: STUDENT_ID }],
    });
  });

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
