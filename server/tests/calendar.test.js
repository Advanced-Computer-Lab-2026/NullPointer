import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import CalendarConnection from '../src/models/CalendarConnection.js';
import { signToken } from '../src/utils/jwt.js';
import { encryptToken, decryptToken } from '../src/utils/tokenCrypto.js';
import { ROLES } from '../src/config/constants.js';
import { env } from '../src/config/env.js';
import { getMyProcessedScheduleForExport } from '../src/services/schedule.service.js';
import { getMyExams } from '../src/services/myExams.service.js';
import * as google from '../src/services/calendar/google.provider.js';
import { signState } from '../src/services/calendar.service.js';
import { ApiError } from '../src/utils/ApiError.js';

// REQ-116: /api/calendar. Models, the schedule reader and the Google calls are mocked, so nothing reaches a database
// or Google. The event builder (calendarEvents.js) runs for real.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/CalendarConnection.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), findOneAndUpdate: vi.fn(), updateOne: vi.fn(), deleteOne: vi.fn() },
}));
vi.mock('../src/services/schedule.service.js', () => ({ getMyProcessedScheduleForExport: vi.fn() }));
vi.mock('../src/services/myExams.service.js', () => ({
  getMyExams: vi.fn(async () => ({ published: false, term: null, exams: [] })),
}));
vi.mock('../src/services/calendar/google.provider.js', async (importOriginal) => ({
  ...(await importOriginal()),
  exchangeCode: vi.fn(),
  refreshAccessToken: vi.fn(),
  revokeToken: vi.fn(),
  insertEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
}));

const BASE = '/api/calendar';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const OTHER_USER_ID = id(0x902);
const CONNECTION_ID = id(0xc01);
const HOUR = 60 * 60 * 1000;

const chain = (value) => {
  const query = { select: () => query, lean: async () => value };
  return query;
};

const loginAs = (role, userId = USER_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: userId, role, isActive: true });
  return `Bearer ${signToken({ _id: userId, role })}`;
};

const session = (over = {}) => ({
  offeringId: 'off1',
  courseCode: 'CSEN 102',
  courseName: 'Introduction to Computer Science',
  instructors: ['Dr. Example'],
  slotId: 'slot1',
  type: 'lecture',
  groupNumber: 1,
  day: 'Saturday',
  startTime: '08:30',
  endTime: '10:00',
  room: 'H13',
  week: null,
  ...over,
});

const SCHEDULE = {
  scheduleId: 'sch1',
  status: 'processed',
  isFinal: true,
  updatedAt: new Date('2026-09-01T10:00:00Z'),
  term: {
    id: 'term1',
    academicYear: '2026/2027',
    season: 'Winter',
    teachingStart: new Date('2026-09-18T21:00:00Z'),
    teachingEnd: new Date('2026-12-31T00:00:00Z'),
  },
  days: [
    { day: 'Saturday', sessions: [session()] },
    { day: 'Monday', sessions: [session({ slotId: 'slot2', type: 'tutorial', day: 'Monday', week: 'A' })] },
  ],
};
const KEY1 = 'term1:off1:slot1:weekly';
const KEY2 = 'term1:off1:slot2:A';

const connection = (over = {}) => ({
  _id: CONNECTION_ID,
  user: USER_ID,
  provider: 'google',
  accountEmail: 'student@gmail.com',
  calendarId: 'primary',
  connectedAt: new Date('2026-09-01T09:00:00Z'),
  lastSyncedAt: null,
  needsReconnect: false,
  events: [],
  tokens: {
    access: encryptToken('access-1'),
    refresh: encryptToken('refresh-1'),
    expiresAt: new Date(Date.now() + HOUR),
  },
  ...over,
});

let savedGoogle;
beforeEach(() => {
  vi.clearAllMocks();
  savedGoogle = { ...env.google };
  Object.assign(env.google, {
    clientId: 'client-id.apps.googleusercontent.com',
    clientSecret: 'client-secret',
    redirectUri: 'http://localhost:5173/my-schedule',
  });
  getMyProcessedScheduleForExport.mockResolvedValue(SCHEDULE);
  CalendarConnection.find.mockReturnValue(chain([]));
  CalendarConnection.findOne.mockReturnValue(chain(null));
  CalendarConnection.findOneAndUpdate.mockImplementation((_filter, update) =>
    chain({ _id: CONNECTION_ID, events: [], ...update.$setOnInsert, ...update.$set }),
  );
  CalendarConnection.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  CalendarConnection.deleteOne.mockResolvedValue({ deletedCount: 1 });
  google.exchangeCode.mockResolvedValue({
    accessToken: 'access-new',
    refreshToken: 'refresh-new',
    expiresAt: new Date(Date.now() + HOUR),
    scope: 'openid email https://www.googleapis.com/auth/calendar.events',
    accountEmail: 'student@gmail.com',
  });
  google.refreshAccessToken.mockResolvedValue({ accessToken: 'access-2', expiresAt: new Date(Date.now() + HOUR) });
  google.revokeToken.mockResolvedValue(true);
  let n = 0;
  google.insertEvent.mockImplementation(async () => `evt-new-${(n += 1)}`);
  google.updateEvent.mockImplementation(async (_t, _c, eventId) => eventId);
  google.deleteEvent.mockResolvedValue(true);
});
afterEach(() => {
  Object.assign(env.google, savedGoogle);
});

// The `events` saved by the last updateOne that wrote them.
const savedEvents = () =>
  CalendarConnection.updateOne.mock.calls.map(([, u]) => u.$set?.events).filter(Boolean).at(-1);
const savedSet = () => CalendarConnection.updateOne.mock.calls.map(([, u]) => u.$set).filter((s) => s?.events).at(-1);

describe('access to /api/calendar (REQ-116)', () => {
  it('needs a login (401)', async () => {
    const res = await request(app).get(BASE);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])('refuses %s (403)', async (role) => {
    const auth = loginAs(role);
    for (const call of [
      request(app).get(BASE),
      request(app).get(`${BASE}/google/auth-url`),
      request(app).post(`${BASE}/google/sync`),
      request(app).delete(`${BASE}/google`),
    ]) {
      const res = await call.set('Authorization', auth);
      expect(res.status).toBe(403);
    }
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT])('lets a %s in', async (role) => {
    const res = await request(app).get(BASE).set('Authorization', loginAs(role));
    expect(res.status).toBe(200);
  });
});

describe('GET /api/calendar (REQ-116)', () => {
  it('shows Google as available and not connected, and the processed schedule as ready', async () => {
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.data.timezone).toBe('Africa/Cairo');
    expect(res.body.data.schedule).toMatchObject({ available: true, term: { id: 'term1' } });
    const [googleRow, outlookRow] = res.body.data.providers;
    expect(googleRow).toMatchObject({
      provider: 'google',
      available: true,
      configured: true,
      status: 'not_connected',
      connected: false,
    });
    expect(outlookRow).toMatchObject({ provider: 'outlook', available: false, configured: false });
  });

  it('shows the connection, its event count and that the schedule changed since the last sync', async () => {
    CalendarConnection.find.mockReturnValue(
      chain([
        connection({
          lastSyncedAt: new Date('2026-08-01T00:00:00Z'),
          events: [{ key: KEY1, externalId: 'e1' }],
          tokens: undefined,
        }),
      ]),
    );
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.data.providers[0]).toMatchObject({
      status: 'connected',
      accountEmail: 'student@gmail.com',
      eventCount: 1,
      changedSinceSync: true,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/tokens|access-1|refresh-1/);
  });

  it('shows a connection Google refused as needing a reconnect', async () => {
    CalendarConnection.find.mockReturnValue(chain([connection({ needsReconnect: true, tokens: undefined })]));
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.body.data.providers[0]).toMatchObject({ status: 'needs_reconnect', needsReconnect: true });
  });

  it('says the schedule is not available when it is not processed yet', async () => {
    getMyProcessedScheduleForExport.mockRejectedValue(ApiError.notFound('Your processed schedule is not available yet'));
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.schedule).toEqual({ available: false, term: null, updatedAt: null });
  });

  it('says Google is not set up when the server has no Google settings', async () => {
    env.google.clientId = '';
    const res = await request(app).get(BASE).set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.data.providers[0]).toMatchObject({ available: true, configured: false });
  });
});

describe('GET /api/calendar/:provider/auth-url (REQ-116)', () => {
  it("gives Google's sign-in page with a state tied to the student", async () => {
    const res = await request(app).get(`${BASE}/google/auth-url`).set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    const url = new URL(res.body.data.url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('scope')).toContain('https://www.googleapis.com/auth/calendar.events');
    const state = jwt.verify(url.searchParams.get('state'), env.jwtSecret);
    expect(state).toMatchObject({ sub: String(USER_ID), provider: 'google', purpose: 'calendar-connect' });
  });

  it('answers 503 when Google is not set up on the server', async () => {
    env.google.clientSecret = '';
    const res = await request(app).get(`${BASE}/google/auth-url`).set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/not set up/);
  });

  it('refuses Outlook (not supported yet) and unknown providers with 400', async () => {
    const auth = loginAs(ROLES.NORMAL_STUDENT);
    const outlook = await request(app).get(`${BASE}/outlook/auth-url`).set('Authorization', auth);
    expect(outlook.status).toBe(400);
    expect(outlook.body.message).toMatch(/Outlook Calendar is not supported yet/);
    const yahoo = await request(app).get(`${BASE}/yahoo/auth-url`).set('Authorization', auth);
    expect(yahoo.status).toBe(400);
  });
});

describe('POST /api/calendar/:provider/connect (REQ-116)', () => {
  const connect = (auth, body) => request(app).post(`${BASE}/google/connect`).set('Authorization', auth).send(body);

  it('saves the tokens encrypted and answers with the connection, never the tokens', async () => {
    const auth = loginAs(ROLES.NORMAL_STUDENT);
    const res = await connect(auth, { code: 'the-code', state: signState(USER_ID, 'google') });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'connected', accountEmail: 'student@gmail.com', eventCount: 0 });
    expect(JSON.stringify(res.body)).not.toMatch(/access-new|refresh-new|tokens/);
    expect(google.exchangeCode).toHaveBeenCalledWith('the-code');

    const [filter, update, options] = CalendarConnection.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ user: USER_ID, provider: 'google' });
    expect(options).toMatchObject({ upsert: true });
    expect(update.$set.tokens.access).not.toBe('access-new');
    expect(decryptToken(update.$set.tokens.access)).toBe('access-new');
    expect(decryptToken(update.$set.tokens.refresh)).toBe('refresh-new');
    expect(update.$set.needsReconnect).toBe(false);
    expect(JSON.stringify(update)).not.toMatch(/pass/i);
  });

  it('keeps the earlier refresh token when Google sends none', async () => {
    const old = connection();
    CalendarConnection.findOne.mockReturnValue(chain(old));
    google.exchangeCode.mockResolvedValue({ accessToken: 'a', refreshToken: null, expiresAt: new Date(), scope: '' });
    await connect(loginAs(ROLES.NORMAL_STUDENT), { code: 'c', state: signState(USER_ID, 'google') });
    const [, update] = CalendarConnection.findOneAndUpdate.mock.calls[0];
    expect(update.$set.tokens.refresh).toBe(old.tokens.refresh);
  });

  it.each([
    ['started by another account', () => signState(OTHER_USER_ID, 'google')],
    ['for another provider', () => signState(USER_ID, 'outlook')],
    ['expired', () => jwt.sign({ sub: String(USER_ID), provider: 'google', purpose: 'calendar-connect' }, env.jwtSecret, { expiresIn: -10 })],
    ['signed with another secret', () => jwt.sign({ sub: String(USER_ID), provider: 'google', purpose: 'calendar-connect' }, 'other')],
    ['a login token instead of a state', () => signToken({ _id: USER_ID, role: ROLES.NORMAL_STUDENT })],
  ])('refuses a state %s (400) and does not call Google', async (_name, makeState) => {
    const res = await connect(loginAs(ROLES.NORMAL_STUDENT), { code: 'c', state: makeState() });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Connect again/);
    expect(google.exchangeCode).not.toHaveBeenCalled();
    expect(CalendarConnection.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a body with a password field (400): the calendar password is never accepted', async () => {
    const res = await connect(loginAs(ROLES.NORMAL_STUDENT), {
      code: 'c',
      state: signState(USER_ID, 'google'),
      password: 'my-google-password',
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/Never send your calendar password/);
    expect(google.exchangeCode).not.toHaveBeenCalled();
  });

  it('needs the code and the state (400)', async () => {
    const res = await connect(loginAs(ROLES.NORMAL_STUDENT), {});
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path)).toEqual(expect.arrayContaining(['code', 'state']));
  });

  it('passes on a sign-in Google refused (400)', async () => {
    google.exchangeCode.mockRejectedValue(ApiError.badRequest('Google did not accept the sign-in.'));
    const res = await connect(loginAs(ROLES.NORMAL_STUDENT), { code: 'c', state: signState(USER_ID, 'google') });
    expect(res.status).toBe(400);
    expect(CalendarConnection.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('POST /api/calendar/:provider/sync (REQ-116)', () => {
  const sync = (role = ROLES.NORMAL_STUDENT) =>
    request(app).post(`${BASE}/google/sync`).set('Authorization', loginAs(role));

  it('creates one recurring Cairo-time event per session on the first sync', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection()));
    const res = await sync();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ created: 2, updated: 0, deleted: 0, total: 2, skipped: 0 });
    expect(google.insertEvent).toHaveBeenCalledTimes(2);
    const [token, calendarId, event, key] = google.insertEvent.mock.calls[0];
    expect([token, calendarId, key]).toEqual(['access-1', 'primary', KEY1]);
    expect(event).toMatchObject({
      summary: 'CSEN 102 Introduction to Computer Science - Lecture',
      location: 'H13',
      start: { dateTime: '2026-09-19T08:30:00', timeZone: 'Africa/Cairo' },
      recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20261231T215959Z'],
    });
    expect(event.description).toContain('Instructor: Dr. Example');
    expect(google.insertEvent.mock.calls[1][2].recurrence[0]).toContain('INTERVAL=2');
    expect(savedEvents()).toEqual([
      { key: KEY1, externalId: 'evt-new-1' },
      { key: KEY2, externalId: 'evt-new-2' },
    ]);
    expect(savedSet()).toMatchObject({ syncingUntil: null, lastSyncedAt: expect.any(Date) });
  });

  it('adds the published final exams as single events next to the classes', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection()));
    getMyExams.mockResolvedValueOnce({
      published: true,
      term: { id: 'term1', academicYear: '2026/2027', season: 'Winter' },
      publishedAt: '2027-01-01T10:00:00.000Z',
      exams: [
        { offeringId: 'off1', courseCode: 'CSEN 102', courseName: 'Introduction to Computer Science', date: '2027-01-10T00:00:00.000Z', startTime: '09:00', endTime: '11:00', rooms: [{ name: 'H12', seats: 40 }] },
      ],
    });
    const res = await sync();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ created: 3, total: 3, exams: 1 });
    const examCall = google.insertEvent.mock.calls.find((call) => call[3] === 'exam:term1:off1');
    expect(examCall[2]).toMatchObject({
      summary: 'Final exam: CSEN 102 Introduction to Computer Science',
      location: 'H12',
      start: { dateTime: '2027-01-10T09:00:00', timeZone: 'Africa/Cairo' },
    });
    expect(examCall[2].recurrence).toBeUndefined();
  });

  it('syncs only the exams when the schedule is not processed but the exam timetable is published', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection()));
    getMyProcessedScheduleForExport.mockRejectedValueOnce(ApiError.notFound('Your processed schedule is not available yet'));
    getMyExams.mockResolvedValueOnce({
      published: true,
      term: { id: 'term1' },
      exams: [{ offeringId: 'off1', courseCode: 'CSEN 102', courseName: 'Intro', date: '2027-01-10T00:00:00.000Z', startTime: '09:00', endTime: '11:00', rooms: [] }],
    });
    const res = await sync();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ created: 1, total: 1, exams: 1 });
  });

  it('works the same for an advising student with a processed schedule', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection()));
    const res = await sync(ROLES.ADVISING_STUDENT);
    expect(res.status).toBe(200);
    expect(getMyProcessedScheduleForExport).toHaveBeenCalledWith(expect.objectContaining({ role: ROLES.ADVISING_STUDENT }));
  });

  it('updates known events, recreates one deleted in Google and deletes events for sessions that are gone', async () => {
    CalendarConnection.findOne.mockReturnValue(
      chain(
        connection({
          events: [
            { key: KEY1, externalId: 'e1' },
            { key: KEY2, externalId: 'e2' },
            { key: 'term1:old:slot9:weekly', externalId: 'e9' },
          ],
        }),
      ),
    );
    google.updateEvent.mockImplementation(async (_t, _c, eventId) => (eventId === 'e2' ? null : eventId));
    const res = await sync();
    expect(res.body.data).toMatchObject({ created: 1, updated: 1, deleted: 1, total: 2 });
    expect(google.deleteEvent).toHaveBeenCalledWith('access-1', 'primary', 'e9');
    expect(savedEvents()).toEqual([
      { key: KEY1, externalId: 'e1' },
      { key: KEY2, externalId: 'evt-new-1' },
    ]);
  });

  it('refreshes an expired access token and saves the new one encrypted', async () => {
    CalendarConnection.findOne.mockReturnValue(
      chain(connection({ tokens: { ...connection().tokens, expiresAt: new Date(Date.now() - HOUR) } })),
    );
    await sync();
    expect(google.refreshAccessToken).toHaveBeenCalledWith('refresh-1');
    const refreshSave = CalendarConnection.updateOne.mock.calls.find(([, u]) => u.$set?.['tokens.access']);
    expect(decryptToken(refreshSave[1].$set['tokens.access'])).toBe('access-2');
    expect(google.insertEvent.mock.calls[0][0]).toBe('access-2');
  });

  it('asks to connect again when Google refuses the refresh token (409) and remembers it', async () => {
    CalendarConnection.findOne.mockReturnValue(
      chain(connection({ tokens: { ...connection().tokens, expiresAt: new Date(0) } })),
    );
    google.refreshAccessToken.mockRejectedValue(new google.CalendarAuthError());
    const res = await sync();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Connect Google Calendar again/);
    expect(CalendarConnection.updateOne).toHaveBeenCalledWith({ _id: CONNECTION_ID }, { $set: { needsReconnect: true } });
    expect(savedSet()).toMatchObject({ syncingUntil: null });
    expect(savedSet().lastSyncedAt).toBeUndefined();
  });

  it('refuses a connection that already needs a reconnect (409)', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection({ needsReconnect: true })));
    const res = await sync();
    expect(res.status).toBe(409);
    expect(google.insertEvent).not.toHaveBeenCalled();
  });

  it('keeps what was created when Google fails half-way, so the next sync makes no copies', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection()));
    google.insertEvent
      .mockResolvedValueOnce('evt-a')
      .mockRejectedValueOnce(new ApiError(502, 'Google Calendar did not answer. Try again in a moment.'));
    const res = await sync();
    expect(res.status).toBe(502);
    expect(savedEvents()).toEqual([{ key: KEY1, externalId: 'evt-a' }]);
    expect(savedSet().lastSyncedAt).toBeUndefined();
  });

  it('refuses a second sync while one is running (409)', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection()));
    CalendarConnection.updateOne.mockResolvedValueOnce({ matchedCount: 0 });
    const res = await sync();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already running/);
    expect(google.insertEvent).not.toHaveBeenCalled();
  });

  it('refuses when the schedule is not processed yet (409) and calls nothing at Google', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(connection()));
    getMyProcessedScheduleForExport.mockRejectedValue(ApiError.notFound('Your processed schedule is not available yet'));
    const res = await sync(ROLES.ADVISING_STUDENT);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/processed schedule and exam timetable are not available yet/);
    expect(google.insertEvent).not.toHaveBeenCalled();
  });

  it('refuses before connecting (404)', async () => {
    const res = await sync();
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/not connected/);
  });

  it('refuses when Google is not set up on the server (503)', async () => {
    env.google.clientId = '';
    const res = await sync();
    expect(res.status).toBe(503);
  });
});

describe('DELETE /api/calendar/:provider (REQ-116)', () => {
  const disconnect = () => request(app).delete(`${BASE}/google`).set('Authorization', loginAs(ROLES.NORMAL_STUDENT));
  const withEvents = () =>
    connection({ events: [{ key: KEY1, externalId: 'e1' }, { key: KEY2, externalId: 'e2' }] });

  it('deletes the synced events, revokes the access and forgets the connection', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(withEvents()));
    const res = await disconnect();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ provider: 'google', removedEvents: 2, failedEvents: 0, revoked: true });
    expect(google.deleteEvent.mock.calls.map((c) => c[2])).toEqual(['e1', 'e2']);
    expect(google.revokeToken).toHaveBeenCalledWith('refresh-1');
    expect(CalendarConnection.deleteOne).toHaveBeenCalledWith({ _id: CONNECTION_ID });
  });

  it('still forgets the connection when Google cannot be reached, and reports the events left', async () => {
    CalendarConnection.findOne.mockReturnValue(chain(withEvents()));
    google.deleteEvent.mockResolvedValueOnce(true).mockRejectedValueOnce(new ApiError(502, 'down'));
    google.revokeToken.mockResolvedValue(false);
    const res = await disconnect();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ removedEvents: 1, failedEvents: 1, revoked: false });
    expect(CalendarConnection.deleteOne).toHaveBeenCalled();
  });

  it('refuses when nothing is connected (404)', async () => {
    const res = await disconnect();
    expect(res.status).toBe(404);
    expect(CalendarConnection.deleteOne).not.toHaveBeenCalled();
  });
});
