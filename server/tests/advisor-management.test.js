import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Advisor.js', () => ({ default: { findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/AdvisorAssignment.js', () => ({ default: { create: vi.fn(), updateOne: vi.fn(), updateMany: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));

const USER_ID = '64b000000000000000000001';
const OTHER_USER_ID = '64b000000000000000000002';

const makeUser = (role) => ({
  _id: USER_ID,
  email: role === ROLES.ADVISING_STUDENT ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
  fullName: 'Test User',
  role,
  isActive: true,
});

const call = (method, path, user, body = {}) =>
  request(app)
    [method](path)
    .set('Authorization', `Bearer ${signToken(user)}`)
    .send(body);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
});

describe('GET /api/advisors/dropdown-data', () => {
  it('rejects requests without a token', async () => {
    const res = await request(app).get('/api/advisors/dropdown-data');
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.ADMINISTRATOR])(
    'rejects %s users',
    async (role) => {
      const user = makeUser(role);
      User.findById.mockResolvedValue(user);
      const res = await call('get', '/api/advisors/dropdown-data', user);
      expect(res.status).toBe(403);
      expect(User.find).not.toHaveBeenCalled();
    },
  );

  it('allows coordinators to download dropdown data', async () => {
    const coordinator = makeUser(ROLES.COORDINATOR);
    User.findById.mockResolvedValue(coordinator);

    const mockUsers = [
      { _id: 'u1', fullName: 'Student 1', email: 's1@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
      { _id: 'u2', fullName: 'Student 2', email: 's2@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
    ];
    User.find.mockReturnValue({
      select: vi.fn().mockResolvedValue(mockUsers),
    });

    const mockStudents = [
      {
        _id: 'st1',
        user: { _id: 'u1', fullName: 'Student 1', email: 's1@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
        advisor: { _id: 'a1', fullName: 'Advisor 1', email: 'a1@guc.edu.eg', role: ROLES.ADVISOR }
      },
      {
        _id: 'st2',
        user: { _id: 'u2', fullName: 'Student 2', email: 's2@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
        advisor: null
      },
    ];
    Student.find.mockReturnValue({
      populate: vi.fn().mockReturnValue({
        populate: vi.fn().mockResolvedValue(mockStudents),
      }),
    });

    const mockAdvisors = [
      {
        _id: 'rec1',
        user: {
          toObject: () => ({ _id: 'a1', fullName: 'Advisor 1', email: 'a1@guc.edu.eg', role: ROLES.ADVISOR }),
        },
        status: 'active'
      },
    ];
    Advisor.find.mockReturnValue({
      populate: vi.fn().mockResolvedValue(mockAdvisors),
    });

    const res = await call('get', '/api/advisors/dropdown-data', coordinator);

    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledWith({ role: ROLES.ADVISING_STUDENT });
    expect(res.body.data.students).toHaveLength(2);
    expect(res.body.data.advisors).toHaveLength(1);

    // Ensure no sensitive data is leaked
    res.body.data.students.forEach(s => {
      expect(s.passwordHash).toBeUndefined();
      expect(s.password).toBeUndefined();
      expect(s.resetToken).toBeUndefined();
    });
    res.body.data.advisors.forEach(a => {
      expect(a.passwordHash).toBeUndefined();
      expect(a.password).toBeUndefined();
      expect(a.resetToken).toBeUndefined();
    });
  });
});

describe('Coordinator Management Smoke Tests', () => {
  const routes = [
    { method: 'get', path: '/api/advisors/lookup', body: { email: 'test@guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/add-system', body: { advisorEmail: 'test@guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/assign', body: { studentEmail: 's@student.guc.edu.eg', advisorEmail: 'a@guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/remove', body: { studentEmail: 's@student.guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/remove-system', body: { advisorEmail: 'a@guc.edu.eg' } },
  ];

  it.each(routes)('rejects non-coordinator users from %s %s', async ({ method, path, body }) => {
    const roles = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.ADMINISTRATOR];
    for (const role of roles) {
      const user = makeUser(role);
      User.findById.mockResolvedValue(user);
      const res = await call(method, path, user, body);
      expect(res.status).toBe(403);
    }
  });

  it.each(routes)('rejects requests without token for %s %s', async ({ method, path, body }) => {
    const res = await request(app)[method](path).send(body);
    expect(res.status).toBe(401);
  });
});
