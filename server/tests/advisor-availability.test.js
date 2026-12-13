import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import AdvisorAvailability from '../src/models/AdvisorAvailability.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

// Advisor office hours: an Advisor reads and replaces their dated, one-time availability.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/AdvisorAvailability.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));

const ME = '64b000000000000000000001';
const URL = '/api/advisor-availability';
const UPDATED = new Date('2026-12-01T10:00:00Z');
// Sunday 13 Dec 2026, 10:00 in Cairo (UTC+2 in winter).
const NOW = new Date('2026-12-13T08:00:00Z');

const makeUser = (role) => ({
  _id: ME,
  email: 'a@guc.edu.eg',
  fullName: 'Hana Adel',
  role,
  isActive: true,
});
const as = (role, method, body) => {
  const user = makeUser(role);
  User.findById.mockResolvedValue(user);
  const req = request(app)
    [method](URL)
    .set('Authorization', `Bearer ${signToken(user)}`);
  return body ? req.send(body) : req;
};
const stored = (windows) => ({ advisor: ME, windows, updatedAt: UPDATED });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  RevokedToken.exists.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /api/advisor-availability', () => {
  it('rejects a request without a token', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'refuses a %s',
    async (role) => {
      expect((await as(role, 'get')).status).toBe(403);
      expect(AdvisorAvailability.findOne).not.toHaveBeenCalled();
    },
  );

  it('returns no windows for an advisor who never saved any', async () => {
    AdvisorAvailability.findOne.mockReturnValue({ lean: async () => null });
    const res = await as(ROLES.ADVISOR, 'get');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ windows: [], slotMinutes: 15, updatedAt: null });
    expect(AdvisorAvailability.findOne).toHaveBeenCalledWith({ advisor: ME });
  });

  it('returns the windows by date and time, each with its weekday', async () => {
    AdvisorAvailability.findOne.mockReturnValue({
      lean: async () =>
        stored([
          { date: '2026-12-14', startTime: '09:00', endTime: '10:00' },
          { date: '2026-12-13', startTime: '13:00', endTime: '14:00' },
          { date: '2026-12-13', startTime: '11:00', endTime: '12:00' },
        ]),
    });
    const res = await as(ROLES.ADVISOR, 'get');
    expect(res.body.data.windows).toEqual([
      { date: '2026-12-13', day: 'Sunday', startTime: '11:00', endTime: '12:00' },
      { date: '2026-12-13', day: 'Sunday', startTime: '13:00', endTime: '14:00' },
      { date: '2026-12-14', day: 'Monday', startTime: '09:00', endTime: '10:00' },
    ]);
  });

  it('leaves out a window once its last 15-minute time has started', async () => {
    AdvisorAvailability.findOne.mockReturnValue({
      lean: async () =>
        stored([
          { date: '2026-12-12', startTime: '10:00', endTime: '10:15' }, // yesterday
          { date: '2026-12-13', startTime: '10:00', endTime: '10:15' }, // started now
          { date: '2026-12-13', startTime: '09:30', endTime: '10:30' }, // 10:15 is still ahead
          { day: 'Sunday', startTime: '12:00', endTime: '12:15' }, // saved before windows had dates
        ]),
    });
    const res = await as(ROLES.ADVISOR, 'get');
    expect(res.body.data.windows).toEqual([
      { date: '2026-12-13', day: 'Sunday', startTime: '09:30', endTime: '10:30' },
    ]);
  });
});

describe('PUT /api/advisor-availability', () => {
  const saved = (windows) =>
    AdvisorAvailability.findOneAndUpdate.mockReturnValue({ lean: async () => stored(windows) });

  it.each([ROLES.ADVISING_STUDENT, ROLES.COORDINATOR])('refuses a %s', async (role) => {
    const res = await as(role, 'put', { windows: [] });
    expect(res.status).toBe(403);
    expect(AdvisorAvailability.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('replaces the windows of the logged-in advisor only, sorted by date and time', async () => {
    const windows = [
      { date: '2026-12-15', startTime: '12:00', endTime: '13:00' },
      { date: '2026-12-14', startTime: '10:00', endTime: '11:00' },
      { date: '2026-12-14', startTime: '11:00', endTime: '11:30' },
    ];
    saved(windows);
    const res = await as(ROLES.ADVISOR, 'put', { windows, advisor: 'someone-else' });
    expect(res.status).toBe(200);
    const [filter, update, options] = AdvisorAvailability.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ advisor: ME });
    expect(update.$set.windows).toEqual([
      { date: '2026-12-14', startTime: '10:00', endTime: '11:00' },
      { date: '2026-12-14', startTime: '11:00', endTime: '11:30' },
      { date: '2026-12-15', startTime: '12:00', endTime: '13:00' },
    ]);
    expect(update.$set.updatedBy).toBe(ME);
    expect(options).toMatchObject({ upsert: true, new: true, runValidators: true });
    expect(res.body.data.windows).toHaveLength(3);
  });

  it('drops windows that are already over instead of saving them', async () => {
    saved([]);
    const res = await as(ROLES.ADVISOR, 'put', {
      windows: [
        { date: '2026-12-12', startTime: '10:00', endTime: '10:15' },
        { date: '2026-12-13', startTime: '12:00', endTime: '12:15' },
      ],
    });
    expect(res.status).toBe(200);
    const [, update] = AdvisorAvailability.findOneAndUpdate.mock.calls[0];
    expect(update.$set.windows).toEqual([
      { date: '2026-12-13', startTime: '12:00', endTime: '12:15' },
    ]);
  });

  it('accepts an empty list (no office hours)', async () => {
    saved([]);
    const res = await as(ROLES.ADVISOR, 'put', { windows: [] });
    expect(res.status).toBe(200);
    expect(res.body.data.windows).toEqual([]);
  });

  it.each([
    ['a missing list', {}],
    [
      'a weekday instead of a date',
      { windows: [{ day: 'Sunday', startTime: '10:00', endTime: '11:00' }] },
    ],
    ['a bad date', { windows: [{ date: '19-12-2026', startTime: '10:00', endTime: '11:00' }] }],
    ['a bad time', { windows: [{ date: '2026-12-14', startTime: '9am', endTime: '11:00' }] }],
    [
      'too many windows',
      {
        windows: Array.from({ length: 31 }, () => ({
          date: '2026-12-14',
          startTime: '10:00',
          endTime: '10:15',
        })),
      },
    ],
  ])('refuses %s', async (_label, body) => {
    const res = await as(ROLES.ADVISOR, 'put', body);
    expect(res.status).toBe(400);
    expect(AdvisorAvailability.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ['a Friday', '2026-12-18', 'Office hours can be on Saturday to Thursday only.'],
    ['a date that does not exist', '2026-02-30', 'Pick a real date.'],
    ['a date after this week', '2026-12-20', 'Office hours can be added for the next 7 days only.'],
  ])('refuses %s', async (_label, date, message) => {
    // Today is Sunday 13 Dec, so the last allowed date is Saturday 19 Dec.
    const res = await as(ROLES.ADVISOR, 'put', {
      windows: [{ date, startTime: '10:00', endTime: '10:15' }],
    });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ path: 'windows.0.date', message }]);
  });

  it('refuses a window that ends before it starts', async () => {
    const res = await as(ROLES.ADVISOR, 'put', {
      windows: [{ date: '2026-12-14', startTime: '11:00', endTime: '10:00' }],
    });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('windows.0.endTime');
  });

  it('refuses times that are not on a quarter hour', async () => {
    const res = await as(ROLES.ADVISOR, 'put', {
      windows: [{ date: '2026-12-14', startTime: '10:10', endTime: '11:00' }],
    });
    expect(res.status).toBe(400);
    expect(res.body.details[0].message).toMatch(/quarter hour/);
  });

  it('refuses overlapping windows on the same date and names the window', async () => {
    const res = await as(ROLES.ADVISOR, 'put', {
      windows: [
        { date: '2026-12-14', startTime: '10:00', endTime: '12:00' },
        { date: '2026-12-15', startTime: '10:00', endTime: '12:00' },
        { date: '2026-12-14', startTime: '11:30', endTime: '12:30' },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      {
        path: 'windows.2.startTime',
        message: 'Monday 2026-12-14 11:30-12:30 overlaps 10:00-12:00.',
      },
    ]);
    expect(AdvisorAvailability.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
