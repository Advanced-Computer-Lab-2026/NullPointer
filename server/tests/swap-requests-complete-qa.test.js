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

// QA extras for REQ-037: transaction failure, deadline boundary, own-request close scope.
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

describe('POST /api/swap-requests/:id/complete extra cases (REQ-037, QA)', () => {
  const REQUESTER = id(0x502);
  const MINE = { _id: SCHEDULE_ID, status: 'processed', groupNumber: 2, template: id(0x302) };
  const THEIRS = { _id: id(0x602), status: 'processed', groupNumber: 1, template: id(0x301) };
  const OPEN_REQUEST = {
    _id: REQUEST_ID,
    student: REQUESTER,
    term: TERM_ID,
    fromGroup: 1,
    desiredGroups: [2],
    courseCodes: ['CSEN 601', 'CSEN 602'],
    status: 'open',
  };
  const complete = (auth) =>
    request(app).post(`${BASE}/${REQUEST_ID}/complete`).set('Authorization', auth);

  beforeEach(() => {
    SwapRequest.findById.mockReturnValue(chain(OPEN_REQUEST));
    Schedule.findOne.mockImplementation((f) =>
      chain(String(f.student) === String(STUDENT_ID) ? MINE : THEIRS),
    );
    getSwapDestinations.mockResolvedValue({
      currentGroup: {
        templateId: MINE.template,
        groupNumber: 2,
        courseCodes: OPEN_REQUEST.courseCodes,
      },
      destinations: [{ templateId: THEIRS.template, groupNumber: 1 }],
    });
    SwapRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });
    Schedule.updateOne.mockResolvedValue({ modifiedCount: 1 });
    Student.updateOne.mockResolvedValue({ modifiedCount: 1 });
    Student.findById.mockReturnValue(chain({ _id: REQUESTER, user: id(0x902) }));
  });

  it('sends swap.completed to the requester only, never to the completer', async () => {
    await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    const [key, payload] = notifyEvent.mock.calls[0];
    expect(key).toBe('swap.completed');
    expect(payload.users).toEqual([id(0x902)]);
    expect(payload.users).not.toContain(USER_ID);
  });

  it('reads the deadline strictly: a request at a future deadline is completed', async () => {
    Term.findById.mockReturnValue(chain(term(1000)));
    expect((await complete(loginAs(ROLES.NORMAL_STUDENT))).status).toBe(200);
  });

  it('refuses when the second schedule update misses, and does not recompute or notify', async () => {
    Schedule.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(409);
    expect(Student.updateOne).not.toHaveBeenCalled();
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('fails the whole request when closing the own request throws (no notification)', async () => {
    SwapRequest.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockRejectedValueOnce(new Error('write failed'));
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(500);
    expect(notifyEvent).not.toHaveBeenCalled();
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
  });

  it('closes only an open own request of the same term (filter scope) and never the claimed one', async () => {
    await complete(loginAs(ROLES.NORMAL_STUDENT));
    const closeFilter = SwapRequest.updateOne.mock.calls[1][0];
    expect(closeFilter).toEqual({ student: STUDENT_ID, term: TERM_ID, status: 'open' });
  });

  it('never exposes requester identity in the response', async () => {
    const res = await complete(loginAs(ROLES.NORMAL_STUDENT));
    expect(JSON.stringify(res.body)).not.toMatch(/email|fullName|studentId|"student"/);
    expect(Object.keys(res.body.data).sort()).toEqual([
      '_id',
      'closedOwnRequest',
      'newGroup',
      'status',
    ]);
  });
});
