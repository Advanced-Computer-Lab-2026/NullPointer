import http from './http';

// REQ-116: calendar sync (Google Calendar) for Normal and Advising Students.

// GET /api/calendar -> { timezone, schedule: { available, term, updatedAt }, providers: [{ provider, label, available,
//   configured, status, connected, needsReconnect, accountEmail, connectedAt, lastSyncedAt, eventCount, changedSinceSync }] }
export const getCalendarStatus = () => http.get('/calendar').then((res) => res.data.data);

// GET /api/calendar/:provider/auth-url -> { url } (the provider's own sign-in page)
export const getCalendarAuthUrl = (provider = 'google') =>
  http.get(`/calendar/${provider}/auth-url`).then((res) => res.data.data);

// POST /api/calendar/:provider/connect { code, state } -> the connection (same shape as a providers[] row)
export const connectCalendar = (provider, { code, state }) =>
  http.post(`/calendar/${provider}/connect`, { code, state }).then((res) => res.data.data);

// POST /api/calendar/:provider/sync -> { created, updated, deleted, total, skipped, lastSyncedAt }
export const syncCalendar = (provider = 'google') =>
  http.post(`/calendar/${provider}/sync`).then((res) => res.data.data);

// DELETE /api/calendar/:provider -> { provider, removedEvents, failedEvents, revoked }
export const disconnectCalendar = (provider = 'google') =>
  http.delete(`/calendar/${provider}`).then((res) => res.data.data);
