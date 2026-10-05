import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));

const USER_ID = '64b000000000000000000001';

const makeUser = (role) => ({
  _id: USER_ID,
  email: role === ROLES.ADVISING_STUDENT ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
  fullName: 'Test User',
  role,
  isActive: true,
});

const call = (user) =>
  request(app)
    .get('/api/advisors/my-advisor')
    .set('Authorization', `Bearer ${signToken(user)}`);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue({
    populate: vi.fn().mockResolvedValue({
      advisor: { name: 'Dr. Advisor', gucEmail: 'advisor@guc.edu.eg' },
    }),
  });
});

describe('GET /api/advisors/my-advisor', () => {
  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'rejects %s users',
    async (role) => {
      const user = makeUser(role);
      User.findById.mockResolvedValue(user);

      const res = await call(user);

      expect(res.status).toBe(403);
      expect(Student.findOne).not.toHaveBeenCalled();
    },
  );

  it('allows advising students to retrieve their assigned advisor', async () => {
    const user = makeUser(ROLES.ADVISING_STUDENT);
    User.findById.mockResolvedValue(user);

    const res = await call(user);

    expect(res.status).toBe(200);
    expect(Student.findOne).toHaveBeenCalledWith({ user: USER_ID });
    expect(res.body.advisor).toEqual({
      name: 'Dr. Advisor',
      gucEmail: 'advisor@guc.edu.eg',
    });
  });
});
