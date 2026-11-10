import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env } from '../src/config/env.js';
import * as google from '../src/services/calendar/google.provider.js';

// REQ-116: the Google Calendar adapter. fetch is mocked, so nothing reaches Google.

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const idToken = (payload) =>
  ['h', Buffer.from(JSON.stringify(payload)).toString('base64url'), 's'].join('.');
const EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

let saved;
beforeEach(() => {
  saved = { ...env.google };
  Object.assign(env.google, {
    clientId: 'client-id.apps.googleusercontent.com',
    clientSecret: 'client-secret',
    redirectUri: 'http://localhost:5173/my-schedule',
  });
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  Object.assign(env.google, saved);
  vi.unstubAllGlobals();
});

const lastCall = () => fetch.mock.calls.at(-1);
const formOf = (call) => Object.fromEntries(new URLSearchParams(call[1].body));

describe('Google OAuth (REQ-116)', () => {
  it('builds the sign-in URL with client, redirect, events-only scope, offline access and state', () => {
    const url = new URL(google.buildAuthUrl('signed-state'));
    expect(`${url.origin}${url.pathname}`).toBe(google.GOOGLE_AUTH_URL);
    const p = url.searchParams;
    expect(p.get('client_id')).toBe('client-id.apps.googleusercontent.com');
    expect(p.get('redirect_uri')).toBe('http://localhost:5173/my-schedule');
    expect(p.get('response_type')).toBe('code');
    expect(p.get('scope').split(' ')).toEqual(['openid', 'email', EVENTS_SCOPE]);
    expect(p.get('access_type')).toBe('offline');
    expect(p.get('state')).toBe('signed-state');
    expect(url.toString()).not.toContain('client-secret');
  });

  it('exchanges the code for tokens and reads the account e-mail', async () => {
    fetch.mockResolvedValue(
      json(200, {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        scope: `openid ${EVENTS_SCOPE} email`,
        id_token: idToken({ email: 'student@gmail.com' }),
      }),
    );
    const before = Date.now();
    const tokens = await google.exchangeCode('the-code');
    expect(tokens).toMatchObject({ accessToken: 'access-1', refreshToken: 'refresh-1', accountEmail: 'student@gmail.com' });
    expect(tokens.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 3599_000);
    const [url, opts] = lastCall();
    expect(url).toBe(google.GOOGLE_TOKEN_URL);
    expect(opts.method).toBe('POST');
    expect(formOf(lastCall())).toMatchObject({
      code: 'the-code',
      grant_type: 'authorization_code',
      client_secret: 'client-secret',
      redirect_uri: 'http://localhost:5173/my-schedule',
    });
  });

  it('refuses a sign-in where calendar access was not ticked', async () => {
    fetch.mockResolvedValue(json(200, { access_token: 'a', expires_in: 10, scope: 'openid email' }));
    await expect(google.exchangeCode('c')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('turns a refused or failed code exchange into 400 or 502', async () => {
    fetch.mockResolvedValueOnce(json(400, { error: 'invalid_grant' }));
    await expect(google.exchangeCode('bad')).rejects.toMatchObject({ statusCode: 400 });
    fetch.mockResolvedValueOnce(json(503, {}));
    await expect(google.exchangeCode('c')).rejects.toMatchObject({ statusCode: 502 });
    fetch.mockRejectedValueOnce(new TypeError('network down'));
    await expect(google.exchangeCode('c')).rejects.toMatchObject({ statusCode: 502 });
  });

  it('refreshes the access token', async () => {
    fetch.mockResolvedValue(json(200, { access_token: 'access-2', expires_in: 3600, scope: EVENTS_SCOPE }));
    await expect(google.refreshAccessToken('refresh-1')).resolves.toMatchObject({ accessToken: 'access-2' });
    expect(formOf(lastCall())).toMatchObject({ refresh_token: 'refresh-1', grant_type: 'refresh_token' });
  });

  it('asks the student to connect again when the refresh token is refused or missing', async () => {
    fetch.mockResolvedValue(json(400, { error: 'invalid_grant' }));
    const err = await google.refreshAccessToken('revoked').catch((e) => e);
    expect(err).toBeInstanceOf(google.CalendarAuthError);
    expect(err).toMatchObject({ statusCode: 409, needsReconnect: true });
    await expect(google.refreshAccessToken(null)).rejects.toBeInstanceOf(google.CalendarAuthError);
  });

  it('revokes the token and reports whether Google accepted it', async () => {
    fetch.mockResolvedValueOnce(json(200));
    await expect(google.revokeToken('refresh-1')).resolves.toBe(true);
    expect(lastCall()[0]).toBe(google.GOOGLE_REVOKE_URL);
    fetch.mockRejectedValueOnce(new TypeError('offline'));
    await expect(google.revokeToken('refresh-1')).resolves.toBe(false);
    await expect(google.revokeToken(null)).resolves.toBe(false);
  });
});

describe('Google events (REQ-116)', () => {
  const event = { summary: 'CSEN 102 Intro - Lecture', start: {}, end: {}, recurrence: ['RRULE:FREQ=WEEKLY'] };

  it('creates an event in the calendar with the key in a private property', async () => {
    fetch.mockResolvedValue(json(200, { id: 'evt1' }));
    await expect(google.insertEvent('access-1', 'primary', event, 'k1')).resolves.toBe('evt1');
    const [url, opts] = lastCall();
    expect(url).toBe(`${google.GOOGLE_EVENTS_API}/primary/events`);
    expect(opts.method).toBe('POST');
    expect(opts.headers.Authorization).toBe('Bearer access-1');
    expect(JSON.parse(opts.body)).toMatchObject({
      summary: 'CSEN 102 Intro - Lecture',
      status: 'confirmed',
      extendedProperties: { private: { ussKey: 'k1' } },
    });
  });

  it('updates an event, and returns null when it no longer exists', async () => {
    fetch.mockResolvedValueOnce(json(200, { id: 'evt1' }));
    await expect(google.updateEvent('a', 'primary', 'evt1', event, 'k1')).resolves.toBe('evt1');
    expect(lastCall()[0]).toBe(`${google.GOOGLE_EVENTS_API}/primary/events/evt1`);
    expect(lastCall()[1].method).toBe('PUT');
    fetch.mockResolvedValueOnce(json(404, {}));
    await expect(google.updateEvent('a', 'primary', 'gone', event, 'k1')).resolves.toBeNull();
    fetch.mockResolvedValueOnce(json(410, {}));
    await expect(google.updateEvent('a', 'primary', 'gone', event, 'k1')).resolves.toBeNull();
  });

  it('deletes an event; an event already gone counts as deleted', async () => {
    fetch.mockResolvedValueOnce(json(204));
    await expect(google.deleteEvent('a', 'primary', 'evt1')).resolves.toBe(true);
    expect(lastCall()[1].method).toBe('DELETE');
    fetch.mockResolvedValueOnce(json(410, {}));
    await expect(google.deleteEvent('a', 'primary', 'evt1')).resolves.toBe(true);
  });

  it('asks to connect again on 401 or 403 and reports 502 when Google fails', async () => {
    fetch.mockResolvedValueOnce(json(401, {}));
    await expect(google.insertEvent('a', 'primary', event, 'k')).rejects.toBeInstanceOf(google.CalendarAuthError);
    fetch.mockResolvedValueOnce(json(403, {}));
    await expect(google.deleteEvent('a', 'primary', 'e')).rejects.toBeInstanceOf(google.CalendarAuthError);
    fetch.mockResolvedValueOnce(json(500, {}));
    await expect(google.insertEvent('a', 'primary', event, 'k')).rejects.toMatchObject({ statusCode: 502 });
  });

  it('escapes calendar and event ids in the URL', async () => {
    fetch.mockResolvedValue(json(200, { id: 'x' }));
    await google.updateEvent('a', 'me@gmail.com', 'id/1', event, 'k');
    expect(lastCall()[0]).toBe(`${google.GOOGLE_EVENTS_API}/me%40gmail.com/events/id%2F1`);
  });
});
