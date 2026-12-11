import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorMeeting from '../src/models/AdvisorMeeting.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

// Meeting load per advisor, for the Coordinator.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Advisor.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisorMeeting.js', () => ({ default: { aggregate: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));

const NOW = new Date('2026-12-06T08:00:00Z');
const URL = '/api/advisor-meeting-load';

const chain = (value) => {
  const query = { select: () => query, populate: () => query, lean: async () => value };
  return query;
};
const account = (id, fullName, overrides = {}) => ({
  _id: id,
  fullName,
  email: `${id}@guc.edu.eg`,
  role: 'advisor',
  isActive: true,
  ...overrides,
});
const advisorsAre = (users) => Advisor.find.mockReturnValue(chain(users.map((user) => ({ user }))));

const send = (url, role = ROLES.COORDINATOR) => {
  const user = { _id: 'me', role, isActive: true };
  User.findById.mockResolvedValue(user);
  return request(app)
    .get(url)
    .set('Authorization', `Bearer ${signToken(user)}`);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  RevokedToken.exists.mockResolvedValue(null);
  AdvisorMeeting.aggregate.mockResolvedValue([]);
  User.find.mockReturnValue(chain([]));
  advisorsAre([]);
});
afterEach(() => vi.useRealTimers());

describe('GET /api/advisor-meeting-load', () => {
  it('lists active advisors by name, with zeros for those without meetings', async () => {
    advisorsAre([account('a2', 'Omar Fathy'), account('a1', 'Hana Adel')]);
    AdvisorMeeting.aggregate.mockResolvedValue([
      { _id: 'a1', upcoming: 1, attended: 2, noShow: 1, cancelled: 3, total: 7 },
    ]);
    const res = await send(URL);

    expect(res.status).toBe(200);
    expect(Advisor.find).toHaveBeenCalledWith({ status: 'active' });
    expect(res.body.data.items).toEqual([
      {
        id: 'a1',
        name: 'Hana Adel',
        email: 'a1@guc.edu.eg',
        upcoming: 1,
        attended: 2,
        noShow: 1,
        cancelled: 3,
        total: 7,
      },
      {
        id: 'a2',
        name: 'Omar Fathy',
        email: 'a2@guc.edu.eg',
        upcoming: 0,
        attended: 0,
        noShow: 0,
        cancelled: 0,
        total: 0,
      },
    ]);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 2, pages: 1 });
  });

  it('leaves out an inactive account without meetings but keeps one with meetings', async () => {
    advisorsAre([account('a1', 'Gone Quiet', { isActive: false })]);
    AdvisorMeeting.aggregate.mockResolvedValue([
      { _id: 'a9', upcoming: 0, attended: 1, noShow: 0, cancelled: 0, total: 1 },
    ]);
    User.find.mockReturnValue(chain([account('a9', 'Former Advisor', { isActive: false })]));
    const res = await send(URL);

    expect(User.find).toHaveBeenCalledWith({ _id: { $in: ['a9'] } });
    expect(res.body.data.items.map((item) => item.name)).toEqual(['Former Advisor']);
  });

  it('counts only booked meetings from now on as upcoming', async () => {
    await send(URL);
    const [match, group] = AdvisorMeeting.aggregate.mock.calls[0][0];

    expect(match.$match).toEqual({});
    expect(group.$group._id).toBe('$advisor');
    expect(group.$group.upcoming.$sum.$cond[0]).toEqual({
      $and: [{ $eq: ['$status', 'booked'] }, { $gte: ['$startAt', NOW] }],
    });
  });

  it('includes both dates as whole Cairo days', async () => {
    await send(`${URL}?from=2026-12-13&to=2026-12-13`);
    expect(AdvisorMeeting.aggregate.mock.calls[0][0][0].$match).toEqual({
      startAt: {
        $gte: new Date('2026-12-12T22:00:00Z'),
        $lt: new Date('2026-12-13T22:00:00Z'),
      },
    });
  });

  it('pages the list', async () => {
    advisorsAre([account('a1', 'A'), account('a2', 'B'), account('a3', 'C')]);
    const res = await send(`${URL}?page=2&limit=2`);

    expect(res.body.data.items.map((item) => item.name)).toEqual(['C']);
    expect(res.body.data.meta).toEqual({ page: 2, limit: 2, total: 3, pages: 2 });
  });

  it.each(['from=2026-02-30', 'to=tomorrow', 'from=2026-12-14&to=2026-12-13'])(
    'rejects %s',
    async (query) => {
      const res = await send(`${URL}?${query}`);
      expect(res.status).toBe(400);
      expect(AdvisorMeeting.aggregate).not.toHaveBeenCalled();
    },
  );

  it.each([ROLES.ADVISOR, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
    'refuses the role %s',
    async (role) => {
      const res = await send(URL, role);
      expect(res.status).toBe(403);
    },
  );
});
