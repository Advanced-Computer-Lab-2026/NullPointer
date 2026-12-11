import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import CalendarConnection from '../models/CalendarConnection.js';
import { env } from '../config/env.js';
import { CALENDAR_PROVIDERS, CALENDAR_PROVIDER_VALUES, UNIVERSITY_TIMEZONE } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { encryptToken, decryptToken } from '../utils/tokenCrypto.js';
import { getMyProcessedScheduleForExport } from './schedule.service.js';
import { buildCalendarEvents, buildExamEvents } from './calendarEvents.js';
import { getMyExams } from './myExams.service.js';
import * as google from './calendar/google.provider.js';
import { CalendarAuthError } from './calendar/google.provider.js';

// REQ-116: a Normal or Advising Student connects a calendar with OAuth and syncs their processed schedule into it.
// The student signs in on the provider's own page; the platform only keeps the OAuth tokens (encrypted, hidden by
// default) and never asks for or stores the calendar password. Syncing creates one recurring event per session
// (calendarEvents.js); a later sync updates the same events, adds new ones and deletes the ones that are gone.
// The student's published final exams (Sprint 3) are synced too, one event per exam.

const ADAPTERS = { [CALENDAR_PROVIDERS.GOOGLE]: google };
const LABELS = { [CALENDAR_PROVIDERS.GOOGLE]: 'Google Calendar', [CALENDAR_PROVIDERS.OUTLOOK]: 'Outlook Calendar' };
const STATE_PURPOSE = 'calendar-connect';
const STATE_TTL = '10m';
const REFRESH_MARGIN_MS = 60 * 1000;
const SYNC_LOCK_MS = 2 * 60 * 1000;

export const CONNECTION_STATUS = Object.freeze({
  CONNECTED: 'connected',
  NOT_CONNECTED: 'not_connected',
  NEEDS_RECONNECT: 'needs_reconnect',
});

const labelOf = (provider) => LABELS[provider] ?? provider;

function adapterFor(provider) {
  const adapter = ADAPTERS[provider];
  if (!adapter) throw ApiError.badRequest(`${labelOf(provider)} is not supported yet. Use Google Calendar.`);
  return adapter;
}

function configuredAdapter(provider) {
  const adapter = adapterFor(provider);
  if (!adapter.isConfigured()) {
    throw new ApiError(
      503,
      `${labelOf(provider)} sync is not set up on this server yet. Ask the administrator to add the settings.`,
    );
  }
  return adapter;
}

// ---------------------------------------------------------------------------------------------------------------
// The OAuth "state": a short-lived signed value that ties Google's answer to the student who started the sign-in.
// ---------------------------------------------------------------------------------------------------------------

export const signState = (userId, provider) =>
  jwt.sign({ sub: String(userId), provider, purpose: STATE_PURPOSE, nonce: randomUUID() }, env.jwtSecret, {
    expiresIn: STATE_TTL,
  });

function checkState(state, userId, provider) {
  let payload;
  try {
    payload = jwt.verify(state, env.jwtSecret);
  } catch {
    payload = null;
  }
  if (!payload || payload.purpose !== STATE_PURPOSE || payload.provider !== provider || payload.sub !== String(userId)) {
    throw ApiError.badRequest(
      `This ${labelOf(provider)} sign-in has expired or was started by another account. Connect again.`,
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------

const findConnection = (userId, provider, withTokens = false) => {
  const query = CalendarConnection.findOne({ user: userId, provider });
  return (withTokens ? query.select('+tokens') : query).lean();
};

// The student's processed schedule, or null when there is none yet (REQ-049 rules: processed only).
async function processedScheduleOrNull(user) {
  try {
    return await getMyProcessedScheduleForExport(user);
  } catch (err) {
    if (err?.statusCode === 404) return null;
    throw err;
  }
}

// The student's published final exams of the current term; null when the timetable is not published or unreadable.
async function publishedExamsOrNull(user) {
  try {
    const mine = await getMyExams(user);
    return mine.published && mine.exams.length ? mine : null;
  } catch (err) {
    if (err?.statusCode === 404) return null;
    throw err;
  }
}

const statusOf = (connection) => {
  if (!connection) return CONNECTION_STATUS.NOT_CONNECTED;
  return connection.needsReconnect ? CONNECTION_STATUS.NEEDS_RECONNECT : CONNECTION_STATUS.CONNECTED;
};

function summary(provider, connection, schedule, exams = null) {
  const adapter = ADAPTERS[provider];
  const lastSyncedAt = connection?.lastSyncedAt ?? null;
  const updates = [schedule?.updatedAt, exams?.publishedAt].filter(Boolean).map((d) => new Date(d).getTime());
  const scheduleUpdatedAt = updates.length ? new Date(Math.max(...updates)) : null;
  return {
    provider,
    label: labelOf(provider),
    available: Boolean(adapter),
    configured: Boolean(adapter?.isConfigured()),
    status: statusOf(connection),
    connected: Boolean(connection),
    needsReconnect: Boolean(connection?.needsReconnect),
    accountEmail: connection?.accountEmail || null,
    connectedAt: connection?.connectedAt ?? null,
    lastSyncedAt,
    eventCount: connection?.events?.length ?? 0,
    changedSinceSync: Boolean(
      lastSyncedAt && scheduleUpdatedAt && scheduleUpdatedAt.getTime() > new Date(lastSyncedAt).getTime(),
    ),
  };
}

/** GET /api/calendar: every provider with the student's connection, and whether a processed schedule exists. */
export async function getCalendarStatus(user) {
  const [connections, schedule, exams] = await Promise.all([
    CalendarConnection.find({ user: user._id }).lean(),
    processedScheduleOrNull(user),
    publishedExamsOrNull(user),
  ]);
  const byProvider = new Map(connections.map((c) => [c.provider, c]));
  return {
    timezone: UNIVERSITY_TIMEZONE,
    schedule: {
      available: Boolean(schedule),
      term: schedule?.term ?? null,
      updatedAt: schedule?.updatedAt ?? null,
    },
    exams: { available: Boolean(exams), count: exams?.exams.length ?? 0, publishedAt: exams?.publishedAt ?? null },
    providers: CALENDAR_PROVIDER_VALUES.map((p) => summary(p, byProvider.get(p), schedule, exams)),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Connecting
// ---------------------------------------------------------------------------------------------------------------

/** GET /api/calendar/:provider/auth-url: where to send the student to sign in and allow access. */
export function getAuthUrl(user, provider) {
  const adapter = configuredAdapter(provider);
  return { url: adapter.buildAuthUrl(signState(user._id, provider)) };
}

/** POST /api/calendar/:provider/connect: saves the tokens from Google's answer. Reconnecting keeps the synced events. */
export async function connectCalendar(user, provider, { code, state }) {
  const adapter = configuredAdapter(provider);
  checkState(state, user._id, provider);
  const tokens = await adapter.exchangeCode(code);
  const existing = await findConnection(user._id, provider, true);
  // Google sends a refresh token on every consent here (prompt=consent); keep the old one if it ever does not.
  const refresh = tokens.refreshToken ? encryptToken(tokens.refreshToken) : (existing?.tokens?.refresh ?? null);

  const connection = await CalendarConnection.findOneAndUpdate(
    { user: user._id, provider },
    {
      $set: {
        accountEmail: tokens.accountEmail ?? '',
        tokens: {
          access: encryptToken(tokens.accessToken),
          refresh,
          expiresAt: tokens.expiresAt,
          scope: tokens.scope ?? '',
        },
        calendarId: existing?.calendarId ?? 'primary',
        connectedAt: new Date(),
        needsReconnect: false,
        syncingUntil: null,
      },
      $setOnInsert: { user: user._id, provider, events: [], lastSyncedAt: null },
    },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
  ).lean();

  const [schedule, exams] = await Promise.all([processedScheduleOrNull(user), publishedExamsOrNull(user)]);
  return summary(provider, connection, schedule, exams);
}

// ---------------------------------------------------------------------------------------------------------------
// Syncing
// ---------------------------------------------------------------------------------------------------------------

const markNeedsReconnect = (connectionId) =>
  CalendarConnection.updateOne({ _id: connectionId }, { $set: { needsReconnect: true } });

// Runs a provider call; when the provider refuses our tokens, remembers that the student must connect again.
async function guarded(connection, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CalendarAuthError) await markNeedsReconnect(connection._id);
    throw err;
  }
}

// A working access token, refreshed (and saved) when it is about to expire.
async function accessTokenFor(adapter, connection) {
  const access = decryptToken(connection.tokens?.access);
  const expiresAt = connection.tokens?.expiresAt ? new Date(connection.tokens.expiresAt).getTime() : 0;
  if (access && expiresAt - REFRESH_MARGIN_MS > Date.now()) return access;

  const fresh = await guarded(connection, () => adapter.refreshAccessToken(decryptToken(connection.tokens?.refresh)));
  await CalendarConnection.updateOne(
    { _id: connection._id },
    { $set: { 'tokens.access': encryptToken(fresh.accessToken), 'tokens.expiresAt': fresh.expiresAt } },
  );
  return fresh.accessToken;
}

async function connectedOrThrow(user, provider) {
  const connection = await findConnection(user._id, provider, true);
  if (!connection) throw ApiError.notFound(`${labelOf(provider)} is not connected. Connect it first.`);
  return connection;
}

/** POST /api/calendar/:provider/sync: puts the processed schedule and the published final exams into the calendar. */
export async function syncCalendar(user, provider) {
  const adapter = configuredAdapter(provider);
  const connection = await connectedOrThrow(user, provider);
  if (connection.needsReconnect) throw new CalendarAuthError();

  const [schedule, exams] = await Promise.all([processedScheduleOrNull(user), publishedExamsOrNull(user)]);
  if (!schedule && !exams) {
    throw ApiError.conflict(
      'Your processed schedule and exam timetable are not available yet. You can add them to your calendar once they are ready.',
    );
  }
  const classes = schedule ? buildCalendarEvents(schedule) : { events: [], skipped: 0 };
  const finals = buildExamEvents(exams);
  const events = [...classes.events, ...finals.events];
  const skipped = classes.skipped + finals.skipped;

  // Only one sync at a time for a connection.
  const now = new Date();
  const lock = await CalendarConnection.updateOne(
    { _id: connection._id, $or: [{ syncingUntil: null }, { syncingUntil: { $lte: now } }] },
    { $set: { syncingUntil: new Date(now.getTime() + SYNC_LOCK_MS) } },
  );
  if (!lock.matchedCount) throw ApiError.conflict('A sync is already running. Wait a moment and try again.');

  // What is in the calendar right now, kept up to date call by call, so a failure half-way never leaves copies.
  const current = new Map((connection.events ?? []).map((e) => [e.key, e.externalId]));
  const counts = { created: 0, updated: 0, deleted: 0 };
  let finished = false;
  try {
    const token = await accessTokenFor(adapter, connection);
    const { calendarId } = connection;
    const wanted = new Set(events.map((e) => e.key));

    for (const { key, event } of events) {
      const knownId = current.get(key);
      let id = knownId
        ? await guarded(connection, () => adapter.updateEvent(token, calendarId, knownId, event, key))
        : null;
      if (id) {
        counts.updated += 1;
      } else {
        id = await guarded(connection, () => adapter.insertEvent(token, calendarId, event, key));
        counts.created += 1;
      }
      current.set(key, id);
    }
    for (const [key, externalId] of [...current]) {
      if (wanted.has(key)) continue;
      await guarded(connection, () => adapter.deleteEvent(token, calendarId, externalId));
      current.delete(key);
      counts.deleted += 1;
    }
    finished = true;
  } finally {
    const lastSyncedAt = new Date();
    await CalendarConnection.updateOne(
      { _id: connection._id },
      {
        $set: {
          events: [...current].map(([key, externalId]) => ({ key, externalId })),
          syncingUntil: null,
          ...(finished ? { lastSyncedAt } : {}),
        },
      },
    );
    if (finished) counts.lastSyncedAt = lastSyncedAt;
  }

  return { ...counts, total: events.length, exams: finals.events.length, skipped, lastSyncedAt: counts.lastSyncedAt };
}

// ---------------------------------------------------------------------------------------------------------------
// Disconnecting
// ---------------------------------------------------------------------------------------------------------------

/**
 * DELETE /api/calendar/:provider: deletes the events this app made, removes the app's access at the provider and
 * forgets the connection. The connection is always removed here, even if the provider cannot be reached.
 */
export async function disconnectCalendar(user, provider) {
  const adapter = adapterFor(provider);
  const connection = await connectedOrThrow(user, provider);
  const events = connection.events ?? [];
  let removedEvents = 0;
  let revoked = false;

  if (adapter.isConfigured() && !connection.needsReconnect) {
    try {
      const token = await accessTokenFor(adapter, connection);
      for (const { externalId } of events) {
        await adapter.deleteEvent(token, connection.calendarId, externalId);
        removedEvents += 1;
      }
    } catch {
      // Tokens refused or the provider is down: the events left behind are reported below.
    }
  }
  if (adapter.isConfigured()) {
    revoked = await adapter.revokeToken(
      decryptToken(connection.tokens?.refresh) ?? decryptToken(connection.tokens?.access),
    );
  }
  await CalendarConnection.deleteOne({ _id: connection._id });
  return { provider, removedEvents, failedEvents: events.length - removedEvents, revoked };
}
