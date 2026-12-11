import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import AdvisorMeeting from '../src/models/AdvisorMeeting.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { paginate } from '../src/utils/pagination.js';
import { ROLES } from '../src/config/constants.js';

// Advisor office hours, advisor side: the meetings list, attended / no-show and the note per meeting.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/AdvisorMeeting.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
vi.mock('../src/utils/pagination.js', async (importOriginal) => ({
  ...(await importOriginal()),
  paginate: vi.fn(),
}));

const ADVISOR_ID = '64b0000000000000000000a1';
const MEETING_ID = '64b0000000000000000000e1';
const NOW = new Date('2026-12-06T08:00:00Z');
const PAST = new Date('2026-12-06T07:00:00Z');
const FUTURE = new Date('2026-12-07T07:00:00Z');
const URL = '/api/advisor-meetings';

const chain = (value) => {
  const query = { select: () => query, populate: () => query, lean: async () => value };
  return query;
};

const meeting = (overrides = {}) => ({
  _id: MEETING_ID,
  startAt: PAST,
  endAt: new Date(PAST.getTime() + 15 * 60 * 1000),
  status: 'booked',
  student: { studentId: '58-10231' },
  studentUser: { fullName: 'Ahmed Hassan' },
  ...overrides,
});

const send = (method, url, body, role = ROLES.ADVISOR) => {
  const user = { _id: ADVISOR_ID, role, isActive: true };
  User.findById.mockResolvedValue(user);
  const req = request(app)
    [method](url)
    .set('Authorization', `Bearer ${signToken(user)}`);
  return body ? req.send(body) : req;
};

const updateReturns = (value) => AdvisorMeeting.findOneAndUpdate.mockReturnValue(chain(value));
const ownMeetingIs = (value) => AdvisorMeeting.findOne.mockReturnValue(chain(value));
const pageOf = (items) =>
  paginate.mockResolvedValue({
    items,
    meta: { page: 1, limit: 20, total: items.length, pages: 1 },
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  RevokedToken.exists.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe('GET /api/advisor-meetings', () => {
  it('lists only the meetings of the logged-in advisor, latest first', async () => {
    pageOf([meeting()]);
    const res = await send('get', URL);

    expect(res.status).toBe(200);
    expect(paginate.mock.calls[0][1]).toEqual({ advisor: ADVISOR_ID });
    expect(paginate.mock.calls[0][2].sort).toEqual({ startAt: -1, _id: -1 });
    expect(res.body.data.meta.total).toBe(1);
    expect(res.body.data.items[0]).toMatchObject({
      id: MEETING_ID,
      status: 'booked',
      note: '',
      student: { name: 'Ahmed Hassan', studentId: '58-10231' },
      canMarkOutcome: true,
      canEditNote: true,
    });
  });

  it('filters upcoming meetings by status, soonest first', async () => {
    pageOf([meeting({ startAt: FUTURE })]);
    const res = await send('get', `${URL}?status=booked&when=upcoming`);

    expect(paginate.mock.calls[0][1]).toEqual({
      advisor: ADVISOR_ID,
      status: 'booked',
      startAt: { $gt: NOW },
    });
    expect(paginate.mock.calls[0][2].sort).toEqual({ startAt: 1, _id: 1 });
    expect(res.body.data.items[0].canMarkOutcome).toBe(false);
  });

  it('filters past meetings', async () => {
    pageOf([]);
    await send('get', `${URL}?when=past`);
    expect(paginate.mock.calls[0][1].startAt).toEqual({ $lte: NOW });
  });

  it('allows no marking and no note on a cancelled meeting', async () => {
    pageOf([meeting({ status: 'cancelled' })]);
    const res = await send('get', URL);
    expect(res.body.data.items[0]).toMatchObject({ canMarkOutcome: false, canEditNote: false });
  });

  it.each(['status=done', 'when=today'])('rejects the filter %s', async (query) => {
    const res = await send('get', `${URL}?${query}`);
    expect(res.status).toBe(400);
    expect(paginate).not.toHaveBeenCalled();
  });

  it.each([ROLES.ADVISING_STUDENT, ROLES.COORDINATOR])('refuses the role %s', async (role) => {
    const res = await send('get', URL, null, role);
    expect(res.status).toBe(403);
  });

  it('needs a login', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });
});

describe('PATCH /api/advisor-meetings/:id/outcome', () => {
  const url = `${URL}/${MEETING_ID}/outcome`;

  it('marks a started meeting in one guarded update and records it', async () => {
    updateReturns(meeting({ status: 'attended', note: 'Good', outcomeAt: NOW }));
    const res = await send('patch', url, { status: 'attended', note: 'Good' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('attended');
    const [filter, update] = AdvisorMeeting.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({
      _id: MEETING_ID,
      advisor: ADVISOR_ID,
      status: { $in: ['booked', 'attended', 'no_show'] },
      startAt: { $lte: NOW },
    });
    expect(update.$set).toEqual({
      status: 'attended',
      outcomeBy: ADVISOR_ID,
      outcomeAt: NOW,
      note: 'Good',
    });
    expect(update.$push.history).toMatchObject({
      action: 'attended',
      by: ADVISOR_ID,
      note: 'Good',
    });
  });

  it('leaves the note alone when none is sent', async () => {
    updateReturns(meeting({ status: 'no_show' }));
    await send('patch', url, { status: 'no_show' });

    const update = AdvisorMeeting.findOneAndUpdate.mock.calls[0][1];
    expect(update.$set).not.toHaveProperty('note');
    expect(update).not.toHaveProperty('$unset');
  });

  it('answers 404 for an unknown or someone else’s meeting', async () => {
    updateReturns(null);
    ownMeetingIs(null);
    const res = await send('patch', url, { status: 'attended' });

    expect(res.status).toBe(404);
    expect(AdvisorMeeting.findOne).toHaveBeenCalledWith({ _id: MEETING_ID, advisor: ADVISOR_ID });
  });

  it('refuses a cancelled meeting', async () => {
    updateReturns(null);
    ownMeetingIs(meeting({ status: 'cancelled' }));
    const res = await send('patch', url, { status: 'attended' });
    expect(res.status).toBe(409);
  });

  it('refuses a meeting that has not started', async () => {
    updateReturns(null);
    ownMeetingIs(meeting({ startAt: FUTURE }));
    const res = await send('patch', url, { status: 'attended' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/only after it has started/);
  });

  it.each([
    {},
    { status: 'cancelled' },
    { status: 'booked' },
    { status: 'attended', note: 'x'.repeat(501) },
  ])('rejects an invalid body', async (body) => {
    const res = await send('patch', url, body);
    expect(res.status).toBe(400);
    expect(AdvisorMeeting.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects an invalid id', async () => {
    const res = await send('patch', `${URL}/abc/outcome`, { status: 'attended' });
    expect(res.status).toBe(400);
  });

  it('refuses a student', async () => {
    const res = await send('patch', url, { status: 'attended' }, ROLES.ADVISING_STUDENT);
    expect(res.status).toBe(403);
    expect(AdvisorMeeting.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/advisor-meetings/:id/note', () => {
  const url = `${URL}/${MEETING_ID}/note`;

  it('writes the note without changing the status', async () => {
    updateReturns(meeting({ note: 'Plan CSEN 704' }));
    const res = await send('patch', url, { note: 'Plan CSEN 704' });

    expect(res.status).toBe(200);
    expect(res.body.data.note).toBe('Plan CSEN 704');
    const [filter, update] = AdvisorMeeting.findOneAndUpdate.mock.calls[0];
    expect(filter.advisor).toBe(ADVISOR_ID);
    expect(update.$set).toEqual({ note: 'Plan CSEN 704' });
    expect(update.$push.history).toMatchObject({ action: 'note', by: ADVISOR_ID });
  });

  it('clears the note with an empty string', async () => {
    updateReturns(meeting());
    await send('patch', url, { note: '' });

    const update = AdvisorMeeting.findOneAndUpdate.mock.calls[0][1];
    expect(update.$unset).toEqual({ note: 1 });
    expect(update).not.toHaveProperty('$set');
  });

  it('refuses a cancelled meeting', async () => {
    updateReturns(null);
    ownMeetingIs(meeting({ status: 'cancelled' }));
    const res = await send('patch', url, { note: 'x' });
    expect(res.status).toBe(409);
  });

  it('answers 404 for someone else’s meeting', async () => {
    updateReturns(null);
    ownMeetingIs(null);
    const res = await send('patch', url, { note: 'x' });
    expect(res.status).toBe(404);
  });

  it.each([{}, { note: 'x'.repeat(501) }])('rejects an invalid body', async (body) => {
    const res = await send('patch', url, body);
    expect(res.status).toBe(400);
  });
});
