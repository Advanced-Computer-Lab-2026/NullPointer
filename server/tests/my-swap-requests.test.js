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

// REQ-038: a normal student views their submitted and completed swap requests with group details and statuses.
// The models are mocked, so no database is needed. The other swap rules are tested in swap-requests.test.js.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { find: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/SwapRequest.js', () => ({
  default: { find: vi.fn(), countDocuments: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/services/swapDestination.service.js', () => ({ getSwapDestinations: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const BASE = '/api/swap-requests';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const OTHER_STUDENT = id(0x502);
const TERM_ID = id(0x101);
const OWN_REQUEST = id(0x701);
const COMPLETED_FOR_OTHER = id(0x702);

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

const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: USER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@student.guc.edu.eg', fullName: 'X', role })}`;
};
const list = (auth, query = {}) => request(app).get(BASE).query(query).set('Authorization', auth);

const ownWithdrawn = {
  _id: OWN_REQUEST,
  student: STUDENT_ID,
  term: TERM_ID,
  fromGroup: 1,
  desiredGroups: [2, 3],
  courseCodes: ['CSEN 701', 'CSEN 702'],
  status: 'withdrawn',
  createdAt: new Date('2026-11-05T10:00:00Z'),
  completedAt: null,
  completedBy: null,
  history: [
    { status: 'open', by: USER_ID, at: new Date('2026-11-05T10:00:00Z'), note: '' },
    { status: 'withdrawn', by: USER_ID, at: new Date('2026-11-06T10:00:00Z'), note: '' },
  ],
};
const completedForOther = {
  _id: COMPLETED_FOR_OTHER,
  student: OTHER_STUDENT,
  term: TERM_ID,
  fromGroup: 1,
  desiredGroups: [2],
  courseCodes: ['CSEN 701', 'CSEN 702'],
  status: 'completed',
  createdAt: new Date('2026-11-04T10:00:00Z'),
  completedAt: new Date('2026-11-04T12:00:00Z'),
  completedBy: STUDENT_ID,
  history: [
    { status: 'open', by: id(0x902), at: new Date('2026-11-04T10:00:00Z'), note: '' },
    { status: 'completed', by: USER_ID, at: new Date('2026-11-04T12:00:00Z'), note: '' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID }));
  Term.find.mockImplementation((filter) =>
    // expireIfDue asks for terms whose deadline passed; the list asks for the requests' terms.
    chain(
      filter?.swapDeadline
        ? []
        : [
            {
              _id: TERM_ID,
              academicYear: '2026/2027',
              season: 'Winter',
              swapDeadline: new Date('2026-11-15'),
            },
          ],
    ),
  );
  Schedule.find.mockReturnValue(chain([{ term: TERM_ID, groupNumber: 1 }]));
  SwapRequest.find.mockReturnValue(chain([ownWithdrawn, completedForOther]));
  SwapRequest.countDocuments.mockResolvedValue(2);
});

describe('GET /api/swap-requests (REQ-038)', () => {
  it('lists the requests I submitted and the ones I completed, newest first, with group details and statuses', async () => {
    const res = await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 2, pages: 1 });
    expect(SwapRequest.find).toHaveBeenCalledWith({
      $or: [{ student: STUDENT_ID }, { completedBy: STUDENT_ID }],
    });
    const [mine, completed] = res.body.data.items;
    expect(mine).toMatchObject({
      role: 'requester',
      term: { academicYear: '2026/2027', season: 'Winter' },
      fromGroup: 1,
      desiredGroups: [2, 3],
      courseCodes: ['CSEN 701', 'CSEN 702'],
      status: 'withdrawn',
      currentGroup: 1,
    });
    expect(mine.history.map((h) => h.status)).toEqual(['open', 'withdrawn']);
    expect(completed).toMatchObject({ role: 'completer', status: 'completed', fromGroup: 1 });
    expect(completed.completedAt).toBeTruthy();
  });

  it('never reveals the other student: no student ids and no "by" in the history', async () => {
    const res = await list(loginAs(ROLES.NORMAL_STUDENT));
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(String(OTHER_STUDENT));
    expect(raw).not.toContain(String(id(0x902)));
    for (const item of res.body.data.items) {
      expect(item).not.toHaveProperty('student');
      expect(item).not.toHaveProperty('completedBy');
      for (const entry of item.history) expect(Object.keys(entry).sort()).toEqual(['at', 'status']);
    }
  });

  it('marks my overdue open requests expired before listing them', async () => {
    Term.find.mockImplementation((filter) => chain(filter?.swapDeadline ? [{ _id: TERM_ID }] : []));
    SwapRequest.find
      .mockReturnValueOnce(chain([])) // expiry: none overdue for this student
      .mockReturnValue(chain([]));
    await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(SwapRequest.find).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ student: STUDENT_ID, status: 'open' }),
    );
  });

  it('returns an empty page when there are no requests', async () => {
    SwapRequest.find.mockReturnValue(chain([]));
    SwapRequest.countDocuments.mockResolvedValue(0);
    const res = await list(loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.data).toEqual({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
  });

  it('pages through parsePage and validates the page (400)', async () => {
    SwapRequest.countDocuments.mockResolvedValue(7);
    const paged = await list(loginAs(ROLES.NORMAL_STUDENT), { page: 2, limit: 5 });
    expect(paged.body.data.meta).toEqual({ page: 2, limit: 5, total: 7, pages: 2 });
    expect((await list(loginAs(ROLES.NORMAL_STUDENT), { page: 0 })).status).toBe(400);
  });

  it('answers 404 when the account has no student profile', async () => {
    Student.findOne.mockReturnValue(chain(null));
    expect((await list(loginAs(ROLES.NORMAL_STUDENT))).status).toBe(404);
  });

  it('needs a login (401) and is only for normal students (403)', async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    for (const role of [
      ROLES.ADVISING_STUDENT,
      ROLES.ADVISOR,
      ROLES.COORDINATOR,
      ROLES.ADMINISTRATOR,
    ]) {
      expect((await list(loginAs(role))).status).toBe(403);
    }
  });
});
