import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import { authorize } from '../src/middleware/authorize.js';
import { signToken } from '../src/utils/jwt.js';

<<<<<<< HEAD
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/services/emailOTP.service.js', () => ({
  sendResetTokenEmail: vi.fn().mockResolvedValue(true),
}));
=======
// The User model is mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
>>>>>>> origin/dev

const makeUser = (overrides = {}) => ({
  _id: '64b000000000000000000001',
  email: 'advisor1@guc.edu.eg',
  fullName: 'Hana Adel',
  role: 'advisor',
  isActive: true,
  comparePassword: async (plain) => plain === 'right-password',
  ...overrides,
});
<<<<<<< HEAD

const findOneReturns = (user) =>
  User.findOne.mockReturnValue({ select: vi.fn().mockResolvedValue(user) });
=======
const findOneReturns = (user) => User.findOne.mockReturnValue({ select: vi.fn().mockResolvedValue(user) });
>>>>>>> origin/dev

beforeEach(() => vi.clearAllMocks());

describe('POST /api/auth/login (REQ-001)', () => {
  it('rejects a missing email or password with 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'a@guc.edu.eg' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects an unknown email with 401', async () => {
    findOneReturns(null);
<<<<<<< HEAD
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@guc.edu.eg', password: 'x' });
=======
    const res = await request(app).post('/api/auth/login').send({ email: 'nobody@guc.edu.eg', password: 'x' });
>>>>>>> origin/dev
    expect(res.status).toBe(401);
  });

  it('rejects a wrong password with 401 and the same message', async () => {
    findOneReturns(makeUser());
<<<<<<< HEAD
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'advisor1@guc.edu.eg', password: 'wrong' });
=======
    const res = await request(app).post('/api/auth/login').send({ email: 'advisor1@guc.edu.eg', password: 'wrong' });
>>>>>>> origin/dev
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('rejects an inactive account with 403', async () => {
    findOneReturns(makeUser({ isActive: false }));
<<<<<<< HEAD
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'advisor1@guc.edu.eg', password: 'right-password' });
=======
    const res = await request(app).post('/api/auth/login').send({ email: 'advisor1@guc.edu.eg', password: 'right-password' });
>>>>>>> origin/dev
    expect(res.status).toBe(403);
  });

  it('returns a token and a public user on success', async () => {
    findOneReturns(makeUser());
<<<<<<< HEAD
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'Advisor1@guc.edu.eg', password: 'right-password' });
    expect(res.status).toBe(200);
    expect(typeof res.body.data.token).toBe('string');
    expect(res.body.data.user).toEqual({
      id: '64b000000000000000000001',
      email: 'advisor1@guc.edu.eg',
      fullName: 'Hana Adel',
      role: 'advisor',
      isActive: true,
=======
    const res = await request(app).post('/api/auth/login').send({ email: 'Advisor1@guc.edu.eg', password: 'right-password' });
    expect(res.status).toBe(200);
    expect(typeof res.body.data.token).toBe('string');
    expect(res.body.data.user).toEqual({
      id: '64b000000000000000000001', email: 'advisor1@guc.edu.eg', fullName: 'Hana Adel', role: 'advisor', isActive: true,
>>>>>>> origin/dev
    });
    expect(res.body.data.user.passwordHash).toBeUndefined();
  });
});

describe('GET /api/auth/me and the authenticate middleware', () => {
  it('returns 401 without a token', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('returns 401 for a garbage token', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not-a-token');
    expect(res.status).toBe(401);
  });

  it('returns the current user for a valid token', async () => {
    const user = makeUser();
    User.findById.mockResolvedValue(user);
<<<<<<< HEAD
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signToken(user)}`);
=======
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken(user)}`);
>>>>>>> origin/dev
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('advisor');
  });

  it('rejects a valid token whose account has been deactivated', async () => {
    const user = makeUser({ isActive: false });
    User.findById.mockResolvedValue(user);
<<<<<<< HEAD
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signToken(user)}`);
=======
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken(user)}`);
>>>>>>> origin/dev
    expect(res.status).toBe(401);
  });
});

describe('authorize(...roles)', () => {
  const run = (role, allowed) => {
    let error;
<<<<<<< HEAD
    authorize(...allowed)({ user: { role } }, {}, (e) => {
      error = e;
    });
    return error;
  };
  it('lets an allowed role through', () =>
    expect(run('coordinator', ['coordinator', 'administrator'])).toBeUndefined());
  it('answers 403 for any other role', () =>
    expect(run('advisor', ['coordinator']).statusCode).toBe(403));
});

describe('POST /api/auth/forgot-password and /reset-password', () => {
  it('rejects invalid email format on forgot-password with 400', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'bad-email' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('returns success message even if email does not exist (enumeration protection)', async () => {
    User.findOne.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nonexistent@guc.edu.eg' });
    expect(res.status).toBe(200);
    expect(res.body.message).toContain('If that email exists');
  });

  it('generates and saves OTP for an active user on forgot-password', async () => {
    const mockUser = makeUser({ save: vi.fn().mockResolvedValue(true) });
    User.findOne.mockResolvedValue(mockUser);

    const res = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'advisor1@guc.edu.eg' });
    expect(res.status).toBe(200);
    expect(mockUser.resetToken).toBeDefined();
    expect(mockUser.resetTokenExpires).toBeDefined();
  });

  it('rejects an invalid or expired OTP on reset-password with 400', async () => {
    User.findOne.mockResolvedValue(null);
    const res = await request(app).post('/api/auth/reset-password').send({
      email: 'advisor1@guc.edu.eg',
      otp: '123456',
      newPassword: 'new-secure-password',
    });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('successfully resets the password with a valid OTP', async () => {
    const mockUser = makeUser({ save: vi.fn().mockResolvedValue(true) });
    User.findOne.mockResolvedValue(mockUser);

    const res = await request(app).post('/api/auth/reset-password').send({
      email: 'advisor1@guc.edu.eg',
      otp: '654321',
      newPassword: 'new-secure-password',
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(mockUser.password).toBe('new-secure-password');
    expect(mockUser.resetToken).toBeUndefined();
    expect(mockUser.resetTokenExpires).toBeUndefined();
  });
});
=======
    authorize(...allowed)({ user: { role } }, {}, (e) => { error = e; });
    return error;
  };
  it('lets an allowed role through', () => expect(run('coordinator', ['coordinator', 'administrator'])).toBeUndefined());
  it('answers 403 for any other role', () => expect(run('advisor', ['coordinator']).statusCode).toBe(403));
});
>>>>>>> origin/dev
