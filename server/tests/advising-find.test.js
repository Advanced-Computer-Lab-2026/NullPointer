import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

// The models are mocked, so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));

const makeUser = (role) => ({
  _id: '64b000000000000000000001',
  email: 'user@guc.edu.eg',
  fullName: 'Test User',
  role,
  isActive: true,
});

const studentDoc = (role = ROLES.ADVISING_STUDENT) => ({
  _id: 's1',
  studentId: '64-10001',
  user: { fullName: 'Ahmed Hassan', role },
});

// Student.findOne(...).populate(...).lean() resolves to `doc`.
const studentFindReturns = (doc) =>
  Student.findOne.mockReturnValue({
    populate: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(doc) }),
  });

const find = (user, query = '') => {
  User.findById.mockResolvedValue(user);
  return request(app)
    .get(`/api/advising-students/find${query}`)
    .set('Authorization', `Bearer ${signToken(user)}`);
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
});

describe('GET /api/advising-students/find (REQ-059)', () => {
  it('rejects a request without a token', async () => {
    const res = await request(app).get('/api/advising-students/find?studentId=64-10001');
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT])('rejects a %s', async (role) => {
    const res = await find(makeUser(role), '?studentId=64-10001');
    expect(res.status).toBe(403);
    expect(Student.findOne).not.toHaveBeenCalled();
  });

  it('asks for a student ID', async () => {
    const res = await find(makeUser(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });

  it('rejects a student ID in the wrong format', async () => {
    const res = await find(makeUser(ROLES.COORDINATOR), '?studentId=abc');
    expect(res.status).toBe(400);
    expect(Student.findOne).not.toHaveBeenCalled();
  });

  it('returns 404 when no student has that ID', async () => {
    studentFindReturns(null);
    const res = await find(makeUser(ROLES.COORDINATOR), '?studentId=99-99999');
    expect(res.status).toBe(404);
  });

  it('returns 404 for a student who is not an advising student', async () => {
    studentFindReturns(studentDoc(ROLES.NORMAL_STUDENT));
    const res = await find(makeUser(ROLES.COORDINATOR), '?studentId=64-10001');
    expect(res.status).toBe(404);
  });

  it.each([ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'lets a %s find one student by ID',
    async (role) => {
      studentFindReturns(studentDoc());
      const res = await find(makeUser(role), '?studentId=64-10001');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ id: 's1', studentId: '64-10001', fullName: 'Ahmed Hassan' });
      expect(Student.findOne).toHaveBeenCalledWith({ studentId: '64-10001' });
    },
  );
});