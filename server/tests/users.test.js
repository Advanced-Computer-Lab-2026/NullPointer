import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({
  default: {
    findOne: vi.fn(),
    findById: vi.fn(),
    find: vi.fn(),
    countDocuments: vi.fn(),
    updateOne: vi.fn(),
  },
}));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));

const ADMIN_ID = '64b000000000000000000001';
const TARGET_ID = '64b000000000000000000002';

const makeUser = (overrides = {}) => ({
  _id: ADMIN_ID,
  email: 'admin@guc.edu.eg',
  fullName: 'Amira Administrator',
  role: ROLES.ADMINISTRATOR,
  isActive: true,
  ...overrides,
});

const makeTarget = (overrides = {}) => ({
  _id: TARGET_ID,
  email: 'advisor1@guc.edu.eg',
  fullName: 'Hana Adel',
  role: ROLES.ADVISOR,
  isActive: true,
  save: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});

const call = (method, url, user = makeUser()) =>
  request(app)
    [method](url)
    .set('Authorization', `Bearer ${signToken(user)}`);

// User.find(...).sort().skip().limit().lean() resolves to `docs`.
const findReturns = (docs) => {
  const chain = {};
  chain.sort = vi.fn().mockReturnValue(chain);
  chain.skip = vi.fn().mockReturnValue(chain);
  chain.limit = vi.fn().mockReturnValue(chain);
  chain.lean = vi.fn().mockResolvedValue(docs);
  User.find.mockReturnValue(chain);
  return chain;
};

// authenticate loads the logged-in user first, then the service loads the target.
const loggedInAdminAndTarget = (target) =>
  User.findById.mockResolvedValueOnce(makeUser()).mockResolvedValueOnce(target);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue(makeUser());
});

describe('REQ-010 user accounts: access', () => {
  it.each([
    ['get', '/api/users'],
    ['patch', `/api/users/${TARGET_ID}/status`],
  ])('%s %s without a token is 401', async (method, url) => {
    const res = await request(app)[method](url).send({ isActive: false });
    expect(res.status).toBe(401);
  });

  it.each(Object.values(ROLES).filter((r) => r !== ROLES.ADMINISTRATOR))(
    '%s cannot list users or change a status (403)',
    async (role) => {
      const user = makeUser({ role });
      User.findById.mockResolvedValue(user);
      const list = await call('get', '/api/users', user);
      const patch = await call('patch', `/api/users/${TARGET_ID}/status`, user).send({
        isActive: false,
      });
      expect(list.status).toBe(403);
      expect(patch.status).toBe(403);
      expect(User.find).not.toHaveBeenCalled();
    },
  );
});

describe('GET /api/users', () => {
  it('lists accounts with paging info and never returns password hashes', async () => {
    const chain = findReturns([
      {
        _id: TARGET_ID,
        email: 'advisor1@guc.edu.eg',
        fullName: 'Hana Adel',
        role: 'advisor',
        isActive: true,
        passwordHash: 'secret',
      },
    ]);
    User.countDocuments.mockResolvedValue(21);

    const res = await call('get', '/api/users?page=2&limit=10');

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 2, limit: 10, total: 21, pages: 3 });
    expect(res.body.data[0]).toEqual({
      id: TARGET_ID,
      fullName: 'Hana Adel',
      email: 'advisor1@guc.edu.eg',
      role: 'advisor',
      isActive: true,
      statusChangedAt: null,
      statusChangedBy: null,
    });
    expect(JSON.stringify(res.body)).not.toContain('secret');
    expect(chain.skip).toHaveBeenCalledWith(10);
  });

  it('applies the role, status and search filters', async () => {
    findReturns([]);
    User.countDocuments.mockResolvedValue(0);
    const res = await call('get', '/api/users?role=advisor&status=inactive&search=hana');
    expect(res.status).toBe(200);
    const filter = User.find.mock.calls[0][0];
    expect(filter.role).toBe('advisor');
    expect(filter.isActive).toBe(false);
    expect(filter.$or).toHaveLength(2);
    expect(filter.$or[0].fullName.test('Hana Adel')).toBe(true);
  });

  it('treats the search text as plain text, not as a regular expression', async () => {
    findReturns([]);
    User.countDocuments.mockResolvedValue(0);
    await call('get', '/api/users?search=' + encodeURIComponent('a.b'));
    const pattern = User.find.mock.calls[0][0].$or[0].fullName;
    expect(pattern.test('a.b')).toBe(true);
    expect(pattern.test('axb')).toBe(false);
  });

  it('rejects an unknown role or status with 400', async () => {
    expect((await call('get', '/api/users?role=boss')).status).toBe(400);
    expect((await call('get', '/api/users?status=maybe')).status).toBe(400);
  });
});

describe('PATCH /api/users/:id/status', () => {
  it('deactivates an account and records who did it and when, without deleting anything', async () => {
    const target = makeTarget();
    loggedInAdminAndTarget(target);

    const res = await call('patch', `/api/users/${TARGET_ID}/status`).send({ isActive: false });

    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(false);
    expect(res.body.data.statusChangedAt).not.toBeNull();
    expect(res.body.data.statusChangedBy).toBe(ADMIN_ID);
    expect(target.isActive).toBe(false);
    expect(target.statusChangedBy).toBe(ADMIN_ID);
    expect(target.statusChangedAt).toBeInstanceOf(Date);
    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: TARGET_ID },
      {
        $set: expect.objectContaining({
          isActive: false,
          statusChangedAt: expect.any(Date),
          statusChangedBy: ADMIN_ID,
        }),
      },
    );
    expect(target.save).not.toHaveBeenCalled();
  });

  it('reactivates a deactivated account', async () => {
    const target = makeTarget({ isActive: false });
    loggedInAdminAndTarget(target);

    const res = await call('patch', `/api/users/${TARGET_ID}/status`).send({ isActive: true });

    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(true);
    expect(res.body.data.statusChangedAt).not.toBeNull();
    expect(res.body.data.statusChangedBy).toBe(ADMIN_ID);
    expect(User.updateOne).toHaveBeenCalledTimes(1);
  });

  it('changes nothing when the account already has that status', async () => {
    const target = makeTarget();
    const initialChangedBy = target.statusChangedBy;
    const initialChangedAt = target.statusChangedAt;
    loggedInAdminAndTarget(target);

    const res = await call('patch', `/api/users/${TARGET_ID}/status`).send({ isActive: true });

    expect(res.status).toBe(200);
    expect(User.updateOne).not.toHaveBeenCalled();
    expect(target.statusChangedBy).toBe(initialChangedBy);
    expect(target.statusChangedAt).toBe(initialChangedAt);
  });

  it('does not let an administrator change their own account (403)', async () => {
    const res = await call('patch', `/api/users/${ADMIN_ID}/status`).send({ isActive: false });
    expect(res.status).toBe(403);
    expect(User.findById).toHaveBeenCalledTimes(1); // only the login check, the target was never loaded
  });

  it('answers 404 for an unknown user', async () => {
    loggedInAdminAndTarget(null);
    const res = await call('patch', `/api/users/${TARGET_ID}/status`).send({ isActive: false });
    expect(res.status).toBe(404);
  });

  it('rejects a bad id or a body without a true/false isActive with 400', async () => {
    const badId = await call('patch', '/api/users/not-an-id/status').send({ isActive: false });
    const noBody = await call('patch', `/api/users/${TARGET_ID}/status`).send({});
    const badValue = await call('patch', `/api/users/${TARGET_ID}/status`).send({
      isActive: 'maybe',
    });
    expect(badId.status).toBe(400);
    expect(noBody.status).toBe(400);
    expect(badValue.status).toBe(400);
  });
});
