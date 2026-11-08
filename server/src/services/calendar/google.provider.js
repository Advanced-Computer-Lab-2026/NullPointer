import { env, isGoogleCalendarConfigured } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

// REQ-116: Google Calendar adapter (OAuth 2.0 authorization-code flow and the Calendar v3 events API).
// Talks to Google with the built-in fetch; no Google library is needed. The student signs in on Google's own page,
// so this app never sees or stores the Google password: it only receives the OAuth tokens.

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_EVENTS_API = 'https://www.googleapis.com/calendar/v3/calendars';
// Only calendar events (not the whole calendar account), plus the e-mail address to show which account is linked.
export const GOOGLE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'];

const TIMEOUT_MS = 15_000;
const UNAVAILABLE = 'Google Calendar did not answer. Try again in a moment.';

/** Google refused our tokens (expired, or the student removed the access): the student must connect again. */
export class CalendarAuthError extends ApiError {
  constructor(message = 'Your Google connection has expired. Connect Google Calendar again.') {
    super(409, message);
    this.needsReconnect = true;
  }
}

export const isConfigured = isGoogleCalendarConfigured;

async function call(url, options = {}) {
  let res;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ApiError(502, UNAVAILABLE);
  }
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, ok: res.ok, body };
}

const form = (fields) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

// The e-mail claim of the id_token. It comes straight from Google's token endpoint over HTTPS, so reading it is enough.
function emailFromIdToken(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.email === 'string' ? payload.email : '';
  } catch {
    return '';
  }
}

const expiresAtFrom = (seconds) => new Date(Date.now() + Math.max(0, Number(seconds) || 0) * 1000);

/** The Google sign-in page to send the student to. `state` comes back unchanged and ties the answer to the student. */
export function buildAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: env.google.clientId,
    redirect_uri: env.google.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline', // gives a refresh token, so later syncs work without signing in again
    prompt: 'consent',
    include_granted_scopes: 'false',
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

/** Swaps the one-time code from Google's redirect for tokens. */
export async function exchangeCode(code) {
  const { ok, status, body } = await call(
    GOOGLE_TOKEN_URL,
    form({
      code,
      client_id: env.google.clientId,
      client_secret: env.google.clientSecret,
      redirect_uri: env.google.redirectUri,
      grant_type: 'authorization_code',
    }),
  );
  if (!ok) {
    if (status >= 500) throw new ApiError(502, UNAVAILABLE);
    throw ApiError.badRequest('Google did not accept the sign-in. Connect Google Calendar again.');
  }
  const scope = body?.scope ?? '';
  if (!scope.split(' ').includes('https://www.googleapis.com/auth/calendar.events')) {
    throw ApiError.badRequest(
      'Calendar access was not allowed. Connect again and tick the box that lets the app manage your events.',
    );
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    expiresAt: expiresAtFrom(body.expires_in),
    scope,
    accountEmail: emailFromIdToken(body.id_token),
  };
}

/** A new access token from the refresh token. Throws CalendarAuthError when Google no longer accepts it. */
export async function refreshAccessToken(refreshToken) {
  if (!refreshToken) throw new CalendarAuthError();
  const { ok, status, body } = await call(
    GOOGLE_TOKEN_URL,
    form({
      refresh_token: refreshToken,
      client_id: env.google.clientId,
      client_secret: env.google.clientSecret,
      grant_type: 'refresh_token',
    }),
  );
  if (!ok) {
    if (status >= 500) throw new ApiError(502, UNAVAILABLE);
    throw new CalendarAuthError();
  }
  return { accessToken: body.access_token, expiresAt: expiresAtFrom(body.expires_in), scope: body.scope ?? '' };
}

/** Removes the app's access at Google. Returns false if Google could not be reached or refused. */
export async function revokeToken(token) {
  if (!token) return false;
  try {
    const { ok } = await call(GOOGLE_REVOKE_URL, form({ token }));
    return ok;
  } catch {
    return false;
  }
}

const eventsUrl = (calendarId, eventId) =>
  `${GOOGLE_EVENTS_API}/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}`;

const authed = (accessToken, method, payload) => ({
  method,
  headers: {
    Authorization: `Bearer ${accessToken}`,
    ...(payload ? { 'Content-Type': 'application/json' } : {}),
  },
  ...(payload ? { body: JSON.stringify(payload) } : {}),
});

// The event as Google stores it: our key goes in a private property so the event can be recognised later.
const googleEvent = (event, key) => ({
  ...event,
  status: 'confirmed', // also restores an event the student deleted by hand
  extendedProperties: { private: { ussKey: key } },
});

function failed(status) {
  if (status === 401) throw new CalendarAuthError();
  if (status === 403) {
    throw new CalendarAuthError(
      'Google Calendar refused the change. Connect again and allow the app to manage your events.',
    );
  }
  throw new ApiError(502, UNAVAILABLE);
}

/** Creates one event. Returns Google's event id. */
export async function insertEvent(accessToken, calendarId, event, key) {
  const res = await call(eventsUrl(calendarId), authed(accessToken, 'POST', googleEvent(event, key)));
  if (!res.ok) failed(res.status);
  return res.body.id;
}

/** Replaces one event. Returns its id, or null when it no longer exists so the caller creates it again. */
export async function updateEvent(accessToken, calendarId, eventId, event, key) {
  const res = await call(eventsUrl(calendarId, eventId), authed(accessToken, 'PUT', googleEvent(event, key)));
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) failed(res.status);
  return res.body?.id ?? eventId;
}

/** Deletes one event. An event that is already gone counts as deleted. */
export async function deleteEvent(accessToken, calendarId, eventId) {
  const res = await call(eventsUrl(calendarId, eventId), authed(accessToken, 'DELETE'));
  if (res.ok || res.status === 404 || res.status === 410) return true;
  failed(res.status);
  return false;
}
