import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { paginate } from '../src/utils/pagination.js';
import { presentExitExamRequest } from '../src/services/myExitExam.service.js';
import { ROLES } from '../src/config/constants.js';

// REQ-115: an advising student views the status and Coordinator response of their own exit-exam requests.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
vi.mock('../src/utils/pagination.js', async (importOriginal) => ({
  ...(await importOriginal()),
  paginate: vi.fn(),
}));

const ME = '64b000000000000000000001';
const REQUEST_ID = '64b0000000000000000000e1';
const META = { page: 1, limit: 20, total: 1, pages: 1 };

const makeUser = (role) => ({
  _id: ME,
  email: 'u@student.guc.edu.eg',
  fullName: 'Test User',
  role,
  isActive: true,
});
const decided = (overrides = {}) => ({
  _id: REQUEST_ID,
  courseCode: 'CSEN 602',
  reason: 'Failed once',
  status: 'rejected',
  createdAt: new Date('2026-10-01T10:00:00Z'),
  decidedAt: new Date('2026-10-05T10:00:00Z'),
  responseNote: 'Not enough grounds',
  advisor: { fullName: 'Hana Adel' },
  decidedBy: { fullName: 'Karim Coordinator' },
  history: [
    { status: 'rejected', at: new Date('2026-10-05T10:00:00Z'), by: { fullName: 'Karim Coordinator' }, note: 'Not enough grounds' },
    { status: 'pending', at: new Date('2026-10-01T10:00:00Z'), by: { fullName: 'Hana Adel' }, note: '' },
  ],
  ...overrides,
});

const studentIs = (doc) => Student.findOne.mockReturnValue({ lean: async () => doc });
const requestIs = (doc) =>
  ExitExamRequest.findOne.mockReturnValue({ populate: () => ({ lean: async () => doc }) });
const get = (url, user) => {
  User.findById.mockResolvedValue(user);
  return request(app).get(url).set('Authorization', `Bearer ${signToken(user)}`);
};
const asStudent = () => makeUser(ROLES.ADVISING_STUDENT);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
});

describe('GET /api/my-exit-exam-requests (REQ-115)', () => {
  it('rejects a request without a token', async () => {
    expect((await request(app).get('/api/my-exit-exam-requests')).status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'refuses a %s',
    async (role) => {
      expect((await get('/api/my-exit-exam-requests', makeUser(role))).status).toBe(403);
      expect(paginate).not.toHaveBeenCalled();
    },
  );

  it('returns an empty list when the account has no student profile', async () => {
    studentIs(null);
    const res = await get('/api/my-exit-exam-requests', asStudent());
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
    expect(paginate).not.toHaveBeenCalled();
  });

  it("returns only the student's own requests with the Coordinator's response", async () => {
    studentIs({ _id: 's1' });
    paginate.mockResolvedValue({ items: [decided()], meta: META });
    const res = await get('/api/my-exit-exam-requests', asStudent());
    expect(res.status).toBe(200);
    expect(paginate).toHaveBeenCalledWith(
      expect.anything(),
      { student: 's1' },
      expect.objectContaining({ sort: { createdAt: -1, _id: -1 } }),
    );
    expect(res.body.data.items[0]).toMatchObject({
      id: REQUEST_ID,
      courseCode: 'CSEN 602',
      status: 'rejected',
      advisor: 'Hana Adel',
      decision: { by: 'Karim Coordinator', note: 'Not enough grounds' },
    });
    expect(res.body.data.meta).toEqual(META);
  });

  it('filters by status', async () => {
    studentIs({ _id: 's1' });
    paginate.mockResolvedValue({ items: [], meta: { ...META, total: 0, pages: 0 } });
    await get('/api/my-exit-exam-requests?status=approved', asStudent());
    expect(paginate).toHaveBeenCalledWith(expect.anything(), { student: 's1', status: 'approved' }, expect.anything());
  });

  it('refuses an unknown status', async () => {
    const res = await get('/api/my-exit-exam-requests?status=maybe', asStudent());
    expect(res.status).toBe(400);
    expect(paginate).not.toHaveBeenCalled();
  });
});

describe('GET /api/my-exit-exam-requests/:id (REQ-115)', () => {
  it('returns one of my requests with its history, oldest first', async () => {
    studentIs({ _id: 's1' });
    requestIs(decided());
    const res = await get(`/api/my-exit-exam-requests/${REQUEST_ID}`, asStudent());
    expect(res.status).toBe(200);
    expect(ExitExamRequest.findOne).toHaveBeenCalledWith({ _id: REQUEST_ID, student: 's1' });
    expect(res.body.data.history.map((h) => h.status)).toEqual(['pending', 'rejected']);
  });

  it('answers 404 for a request that is not mine', async () => {
    studentIs({ _id: 's1' });
    requestIs(null);
    expect((await get(`/api/my-exit-exam-requests/${REQUEST_ID}`, asStudent())).status).toBe(404);
  });

  it('answers 404 when the account has no student profile', async () => {
    studentIs(null);
    expect((await get(`/api/my-exit-exam-requests/${REQUEST_ID}`, asStudent())).status).toBe(404);
  });

  it('refuses an id that is not valid', async () => {
    expect((await get('/api/my-exit-exam-requests/abc', asStudent())).status).toBe(400);
  });
});

describe('presentExitExamRequest (REQ-115)', () => {
  it('has no decision while the request is pending', () => {
    const result = presentExitExamRequest(decided({ status: 'pending', decidedAt: null, decidedBy: null, responseNote: '' }));
    expect(result.decision).toBeNull();
  });

  it('keeps an approved decision that has no note', () => {
    const result = presentExitExamRequest(decided({ status: 'approved', responseNote: '' }));
    expect(result.decision).toMatchObject({ by: 'Karim Coordinator', note: '' });
  });
});
