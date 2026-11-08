import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Notification from '../src/models/Notification.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
vi.mock('../src/models/Notification.js', () => ({
  default: {
    find: vi.fn(),
    findOne: vi.fn(),
    countDocuments: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
  },
}));

const USER_ID = '64b000000000000000000001';
const NOTIFICATION_ID = '64b0000000000000000000aa';

const makeUser = (overrides = {}) => ({
  _id: USER_ID,
  email: 'ahmed@student.guc.edu.eg',
  fullName: 'Ahmed Hassan',
  role: ROLES.ADVISING_STUDENT,
  isActive: true,
  ...overrides,
});

const call = (method, url, user = makeUser()) =>
  request(app)
    [method](url)
    .set('Authorization', `Bearer ${signToken(user)}`);

// Notification.find(...).sort().skip().limit().lean() resolves to `docs`.
const findReturns = (docs) => {
  const chain = {};
  chain.sort = vi.fn().mockReturnValue(chain);
  chain.skip = vi.fn().mockReturnValue(chain);
  chain.limit = vi.fn().mockReturnValue(chain);
  chain.lean = vi.fn().mockResolvedValue(docs);
  Notification.find.mockReturnValue(chain);
  return chain;
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue(makeUser());
});

describe('REQ-005 notifications: authentication', () => {
  it.each([
    ['get', '/api/notifications'],
    ['get', '/api/notifications/unread-count'],
    ['patch', '/api/notifications/read-all'],
    ['patch', `/api/notifications/${NOTIFICATION_ID}/read`],
  ])('%s %s without a token is 401', async (method, url) => {
    const res = await request(app)[method](url);
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });
});

describe('GET /api/notifications', () => {
  it("lists only the logged-in user's notifications with paging info", async () => {
    const docs = [{ _id: NOTIFICATION_ID, title: 'Hello', message: 'Hi', isRead: false }];
    const chain = findReturns(docs);
    Notification.countDocuments.mockResolvedValue(25);

    const res = await call('get', '/api/notifications?page=2&limit=10');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(docs);
    expect(res.body.meta).toEqual({ page: 2, limit: 10, total: 25, pages: 3 });
    expect(Notification.find).toHaveBeenCalledWith({ user: USER_ID });
    expect(chain.skip).toHaveBeenCalledWith(10);
    expect(chain.limit).toHaveBeenCalledWith(10);
  });

  it('adds the unread filter when unread=true', async () => {
    findReturns([]);
    Notification.countDocuments.mockResolvedValue(0);
    const res = await call('get', '/api/notifications?unread=true');
    expect(res.status).toBe(200);
    expect(Notification.find).toHaveBeenCalledWith({ user: USER_ID, isRead: false });
  });

  it('rejects a bad page number with 400', async () => {
    const res = await call('get', '/api/notifications?page=0');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/notifications/unread-count', () => {
  it('returns the number of unread notifications of the logged-in user', async () => {
    Notification.countDocuments.mockResolvedValue(3);
    const res = await call('get', '/api/notifications/unread-count');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { count: 3 } });
    expect(Notification.countDocuments).toHaveBeenCalledWith({ user: USER_ID, isRead: false });
  });
});

describe('PATCH /api/notifications/:id/read', () => {
  it('marks an unread notification as read and stores readAt', async () => {
    const doc = {
      _id: NOTIFICATION_ID,
      isRead: false,
      save: vi.fn().mockResolvedValue(undefined),
      toObject() {
        return { _id: this._id, isRead: this.isRead, readAt: this.readAt };
      },
    };
    Notification.findOne.mockResolvedValue(doc);

    const res = await call('patch', `/api/notifications/${NOTIFICATION_ID}/read`);

    expect(res.status).toBe(200);
    expect(Notification.findOne).toHaveBeenCalledWith({ _id: NOTIFICATION_ID, user: USER_ID });
    expect(doc.save).toHaveBeenCalledTimes(1);
    expect(res.body.data.isRead).toBe(true);
    expect(res.body.data.readAt).toBeTruthy();
  });

  it('does not change a notification that is already read', async () => {
    const readAt = new Date('2026-10-01T10:00:00Z');
    const doc = {
      _id: NOTIFICATION_ID,
      isRead: true,
      readAt,
      save: vi.fn(),
      toObject() {
        return { _id: this._id, isRead: this.isRead, readAt: this.readAt };
      },
    };
    Notification.findOne.mockResolvedValue(doc);

    const res = await call('patch', `/api/notifications/${NOTIFICATION_ID}/read`);

    expect(res.status).toBe(200);
    expect(doc.save).not.toHaveBeenCalled();
    expect(res.body.data.readAt).toBe(readAt.toISOString());
  });

  it('answers 404 for a notification that is missing or belongs to someone else', async () => {
    Notification.findOne.mockResolvedValue(null);
    const res = await call('patch', `/api/notifications/${NOTIFICATION_ID}/read`);
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('rejects an id that is not a valid id with 400', async () => {
    const res = await call('patch', '/api/notifications/not-an-id/read');
    expect(res.status).toBe(400);
    expect(Notification.findOne).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/notifications/read-all', () => {
  it('marks every unread notification of the logged-in user as read', async () => {
    Notification.updateMany.mockResolvedValue({ modifiedCount: 4 });
    const res = await call('patch', '/api/notifications/read-all');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { updated: 4 } });
    const [filter, update] = Notification.updateMany.mock.calls[0];
    expect(filter).toEqual({ user: USER_ID, isRead: false });
    expect(update.$set.isRead).toBe(true);
    expect(update.$set.readAt).toBeInstanceOf(Date);
  });
});

describe('every role can use its own notifications', () => {
  it.each(Object.values(ROLES))('%s gets 200 on the list', async (role) => {
    const user = makeUser({ role });
    User.findById.mockResolvedValue(user);
    findReturns([]);
    Notification.countDocuments.mockResolvedValue(0);
    const res = await call('get', '/api/notifications', user);
    expect(res.status).toBe(200);
  });
});
