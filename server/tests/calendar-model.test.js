import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import CalendarConnection from '../src/models/CalendarConnection.js';
import { encryptToken, decryptToken } from '../src/utils/tokenCrypto.js';
import { UNIVERSITY_TIMEZONE } from '../src/config/constants.js';
import { env, isGoogleCalendarConfigured } from '../src/config/env.js';

// REQ-116: the calendar connection model, token encryption and settings. No database is needed.

const valid = (over = {}) =>
  new CalendarConnection({
    user: new mongoose.Types.ObjectId(),
    provider: 'google',
    connectedAt: new Date(),
    ...over,
  });

describe('CalendarConnection model (REQ-116)', () => {
  it('accepts a Google connection with defaults', async () => {
    const doc = valid();
    await doc.validate();
    expect(doc.calendarId).toBe('primary');
    expect(doc.events).toEqual([]);
    expect(doc.needsReconnect).toBe(false);
    expect(doc.lastSyncedAt).toBeNull();
  });

  it('refuses an unknown provider', async () => {
    await expect(valid({ provider: 'yahoo' }).validate()).rejects.toThrow(/provider/);
  });

  it('requires user, provider and connectedAt', async () => {
    const err = await new CalendarConnection({}).validate().catch((e) => e);
    expect(Object.keys(err.errors)).toEqual(expect.arrayContaining(['user', 'provider', 'connectedAt']));
  });

  it('has no password path anywhere: the calendar password is never stored', () => {
    const paths = [];
    CalendarConnection.schema.eachPath((p) => paths.push(p));
    CalendarConnection.schema.path('tokens').schema.eachPath((p) => paths.push(`tokens.${p}`));
    expect(paths.some((p) => /pass/i.test(p))).toBe(false);
  });

  it('hides the tokens from queries by default', () => {
    expect(CalendarConnection.schema.path('tokens').options.select).toBe(false);
  });

  it('is unique on user + provider', () => {
    const unique = CalendarConnection.schema
      .indexes()
      .find(([fields, opts]) => fields.user === 1 && fields.provider === 1 && opts.unique);
    expect(unique).toBeTruthy();
  });

  it('requires key and externalId on each synced event', async () => {
    const err = await valid({ events: [{}] }).validate().catch((e) => e);
    expect(Object.keys(err.errors)).toEqual(expect.arrayContaining(['events.0.key', 'events.0.externalId']));
  });
});

describe('token encryption (REQ-116)', () => {
  it('round-trips and never stores the plain token', () => {
    const stored = encryptToken('ya29.secret-access-token');
    expect(stored).not.toContain('ya29');
    expect(stored.startsWith('v1:')).toBe(true);
    expect(decryptToken(stored)).toBe('ya29.secret-access-token');
  });

  it('gives a different ciphertext each time', () => {
    expect(encryptToken('same')).not.toBe(encryptToken('same'));
  });

  it('returns null for empty, unknown or tampered values', () => {
    expect(encryptToken('')).toBeNull();
    expect(decryptToken(null)).toBeNull();
    expect(decryptToken('plain-text')).toBeNull();
    const [v, iv, tag, data] = encryptToken('token').split(':');
    const flipped = data.startsWith('A') ? `B${data.slice(1)}` : `A${data.slice(1)}`;
    expect(decryptToken([v, iv, tag, flipped].join(':'))).toBeNull();
  });
});

describe('calendar settings (REQ-116)', () => {
  it('uses the Cairo time zone', () => {
    expect(UNIVERSITY_TIMEZONE).toBe('Africa/Cairo');
  });

  it('is not configured until the Google client id and secret are set', () => {
    const saved = { ...env.google };
    try {
      env.google.clientId = '';
      env.google.clientSecret = '';
      expect(isGoogleCalendarConfigured()).toBe(false);
      env.google.clientId = 'id.apps.googleusercontent.com';
      env.google.clientSecret = 'secret';
      expect(isGoogleCalendarConfigured()).toBe(true);
    } finally {
      Object.assign(env.google, saved);
    }
  });

  it.skipIf(Boolean(process.env.GOOGLE_REDIRECT_URI))('defaults the redirect URI to the My schedule page', () => {
    expect(env.google.redirectUri).toBe('http://localhost:5173/my-schedule');
  });
});
