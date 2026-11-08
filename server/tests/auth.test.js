import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { authorize } from '../src/middleware/authorize.js';
import { signToken, verifyToken } from '../src/utils/jwt.js';

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));

const makeUser = (overrides = {}) => ({
  _id: '64b000000000000000000001',
  email: 'advisor1@guc.edu.eg',
  fullName: 'Hana Adel',
  role: 'advisor',
  isActive: true,
  comparePassword: async (plain) => plain === 'right-password',
  ...overrides,
});

const findOneReturns = (user) =>
  User.findOne.mockReturnValue({ select: vi.fn().mockResolvedValue(user) });

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null); // by default no token is revoked
});

describe('POST /api/auth/login (REQ-001)', () => {
  it('rejects a missing email or password with 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'a@guc.edu.eg' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects an unknown email with 401', async () => {
    findOneReturns(null);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@guc.edu.eg', password: 'x' });
    expect(res.status).toBe(401);
  });

  it('rejects a wrong password with 401 and the same message', async () => {
    findOneReturns(makeUser());
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'advisor1@guc.edu.eg', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('rejects an inactive account with 403', async () => {
    findOneReturns(makeUser({ isActive: false }));
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'advisor1@guc.edu.eg', password: 'right-password' });
    expect(res.status).toBe(403);
  });

  it('returns a token and a public user on success', async () => {
    findOneReturns(makeUser());
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'Advisor1@guc.edu.eg', password: 'right-password' });
    expect(res.status).toBe(200);
    expect(typeof res.body.data.token).toBe('string');
    expect(verifyToken(res.body.data.token).jti).toBeTruthy(); // every token carries a unique id
    expect(res.body.data.user).toEqual({
      id: '64b000000000000000000001',
      email: 'advisor1@guc.edu.eg',
      fullName: 'Hana Adel',
      role: 'advisor',
      isActive: true,
    });
    expect(res.body.data.user.passwordHash).toBeUndefined();
  });

  it('treats regex characters in the email literally', async () => {
    findOneReturns(null);
    const res = await request(app).post('/api/auth/login').send({ email: '(', password: 'x' });
    expect(res.status).toBe(401);
    expect(User.findOne).toHaveBeenCalledWith({ email: '(' });
  });

  it('does not let a pattern match another account', async () => {
    findOneReturns(null);
    const res = await request(app).post('/api/auth/login').send({ email: '.*', password: 'x' });
    expect(res.status).toBe(401);
    expect(User.findOne).toHaveBeenCalledWith({ email: '.*' });
  });

  it('looks the email up trimmed and in lower case', async () => {
    findOneReturns(makeUser());
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: '  Advisor1@GUC.edu.eg ', password: 'right-password' });
    expect(res.status).toBe(200);
    expect(User.findOne).toHaveBeenCalledWith({ email: 'advisor1@guc.edu.eg' });
  });

  it('still rejects an inactive account before checking the password', async () => {
    findOneReturns(makeUser({ isActive: false }));
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'advisor1@guc.edu.eg', password: 'wrong-password' });
    expect(res.status).toBe(403);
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
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signToken(user)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('advisor');
  });

  it('rejects a valid token whose account has been deactivated', async () => {
    const user = makeUser({ isActive: false });
    User.findById.mockResolvedValue(user);
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signToken(user)}`);
    expect(res.status).toBe(401);
  });

  it('rejects a token that was logged out', async () => {
    const user = makeUser();
    User.findById.mockResolvedValue(user);
    RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signToken(user)}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('This session has been logged out');
  });
});

describe('POST /api/auth/logout (REQ-003)', () => {
  it('returns 401 without a token', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(401);
    expect(RevokedToken.create).not.toHaveBeenCalled();
  });

  it('stores the token id with its expiry and answers 200', async () => {
    const user = makeUser();
    User.findById.mockResolvedValue(user);
    const token = signToken(user);
    const { jti, exp } = verifyToken(token);

    const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(RevokedToken.create).toHaveBeenCalledTimes(1);
    const saved = RevokedToken.create.mock.calls[0][0];
    expect(saved.jti).toBe(jti);
    expect(saved.user).toBe(user._id);
    expect(saved.expiresAt.getTime()).toBe(exp * 1000);
  });

  it('does not touch the database for an old token that has no id', async () => {
    const { default: jwt } = await import('jsonwebtoken');
    const user = makeUser();
    User.findById.mockResolvedValue(user);
    const oldToken = jwt.sign({ sub: user._id, role: user.role }, env.jwtSecret, {
      expiresIn: '1h',
    });
    const res = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(res.status).toBe(200);
    expect(RevokedToken.create).not.toHaveBeenCalled();
  });

  it('rejects a token that was logged out', async () => {
    const user = makeUser();
    User.findById.mockResolvedValue(user);
    RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signToken(user)}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('This session has been logged out');
  });
});

describe('authorize(...roles)', () => {
  const run = (role, allowed) => {
    let error;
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
    const select = vi.fn().mockResolvedValue(mockUser);
    User.findOne.mockReturnValue({ select });

    const res = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'advisor1@guc.edu.eg' });
    expect(res.status).toBe(200);
    expect(select).toHaveBeenCalledWith('+passwordHash +password');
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

describe('POST /api/auth/register', () => {
  it('has no public registration endpoint', async () => {
    const res = await request(app).post('/api/auth/register').send({
      fullName: 'Test User',
      email: 'test@guc.edu.eg',
      password: 'Password123!',
      role: 'student',
    });
    expect(res.status).toBe(404);
  });
});
