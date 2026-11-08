import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AxiosError } from 'axios';
import MySchedulePage from '../src/pages/schedule/MySchedulePage';
import { syncMessage } from '../src/utils/calendarSync';
import { NotifyProvider } from '../src/ui';
import { getMyCourses, getMySchedule } from '../src/api/schedules';
import {
  connectCalendar,
  disconnectCalendar,
  getCalendarAuthUrl,
  getCalendarStatus,
  syncCalendar,
} from '../src/api/calendar';

// REQ-116: the "Sync to Google Calendar" button and dialog on My schedule. Server rules: server/tests/calendar.test.js.
// Rendered in StrictMode like the app, so effects run twice: Google's one-time code must still be sent only once.

vi.mock('../src/api/schedules', () => ({
  getMySchedule: vi.fn(),
  getMyCourses: vi.fn(),
  getMyCourse: vi.fn(),
  getMySchedulePdf: vi.fn(),
}));
vi.mock('../src/api/calendar', () => ({
  getCalendarStatus: vi.fn(),
  getCalendarAuthUrl: vi.fn(),
  connectCalendar: vi.fn(),
  syncCalendar: vi.fn(),
  disconnectCalendar: vi.fn(),
}));

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const schedule = (isFinal = true) => ({
  scheduleId: 's1',
  student: { fullName: 'Sara Ali', studentId: '64-10001', major: 'CS', currentSemester: 3 },
  term: { id: 't1', season: 'Winter', academicYear: '2026/2027' },
  groupNumber: 1,
  status: isFinal ? 'processed' : 'ready_for_review',
  isFinal,
  updatedAt: '2026-09-01T10:00:00.000Z',
  days: DAYS.map((day) => ({ day, isDayOff: true, sessions: [] })),
  daysOff: DAYS,
  summary: { totalCourses: 0, totalSessions: 0, hasClashes: false },
});
const COURSES = { courses: [], courseCount: 0, totalCreditHours: 0 };

const googleRow = (over = {}) => ({
  provider: 'google',
  label: 'Google Calendar',
  available: true,
  configured: true,
  status: 'not_connected',
  connected: false,
  needsReconnect: false,
  accountEmail: null,
  connectedAt: null,
  lastSyncedAt: null,
  eventCount: 0,
  changedSinceSync: false,
  ...over,
});
const status = (row = googleRow()) => ({
  timezone: 'Africa/Cairo',
  schedule: {
    available: true,
    term: { id: 't1', teachingStart: '2026-09-19T00:00:00.000Z', teachingEnd: '2026-12-31T00:00:00.000Z' },
    updatedAt: '2026-09-01T10:00:00.000Z',
  },
  providers: [row, { provider: 'outlook', available: false, configured: false }],
});
const CONNECTED = googleRow({
  status: 'connected',
  connected: true,
  accountEmail: 'sara@gmail.com',
  lastSyncedAt: '2026-08-01T10:00:00.000Z',
  eventCount: 12,
  changedSinceSync: true,
});

const httpError = (code, message) =>
  new AxiosError(message, String(code), undefined, undefined, {
    status: code,
    data: { success: false, message },
    statusText: '',
    headers: {},
    config: {},
  });

let lastLocation;
function LocationProbe() {
  lastLocation = useLocation();
  return null;
}
const renderPage = (entry = '/my-schedule') =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[entry]}>
        <NotifyProvider>
          <MySchedulePage />
          <LocationProbe />
        </NotifyProvider>
      </MemoryRouter>
    </StrictMode>,
  );

const originalLocation = window.location;
beforeEach(() => {
  vi.resetAllMocks();
  getMySchedule.mockResolvedValue(schedule());
  getMyCourses.mockResolvedValue(COURSES);
  getCalendarStatus.mockResolvedValue(status());
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, assign: vi.fn() },
  });
});
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

const openDialog = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Sync to Google Calendar/ }));
  return screen.findByRole('dialog');
};

describe('Sync to Google Calendar on My schedule (REQ-116)', () => {
  it('sits next to the PDF buttons and is disabled until the schedule is processed', async () => {
    getMySchedule.mockResolvedValue(schedule(false));
    renderPage();
    const button = await screen.findByRole('button', { name: /Sync to Google Calendar/ });
    expect(button.disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeTruthy();
  });

  it('explains what is synced and sends the student to Google to connect', async () => {
    getCalendarAuthUrl.mockResolvedValue({ url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' });
    renderPage();
    const dialog = await openDialog();
    expect(await within(dialog).findByText('Not connected')).toBeTruthy();
    expect(within(dialog).getByText(/never sees or stores your Google password/)).toBeTruthy();
    expect(within(dialog).getByText('Cairo time (Africa/Cairo)')).toBeTruthy();
    expect(within(dialog).getByText(/weekly repeating event/)).toBeTruthy();
    expect(within(dialog).getByText(/Sep 2026 to 31 Dec 2026/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect Google Calendar' }));
    await waitFor(() =>
      expect(window.location.assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1'),
    );
  });

  it('shows the connection, warns that the schedule changed, and syncs with a success message', async () => {
    getCalendarStatus.mockResolvedValue(status(CONNECTED));
    syncCalendar.mockResolvedValue({ created: 1, updated: 11, deleted: 2, total: 12, skipped: 0 });
    renderPage();
    const dialog = await openDialog();
    expect(await within(dialog).findByText('sara@gmail.com')).toBeTruthy();
    expect(within(dialog).getByText('Connected')).toBeTruthy();
    expect(within(dialog).getByText('12')).toBeTruthy();
    expect(within(dialog).getByText(/Your schedule changed since the last sync/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync now' }));
    expect(
      await screen.findByText('Your schedule is in Google Calendar: 12 classes (1 added, 11 updated, 2 removed).'),
    ).toBeTruthy();
    expect(syncCalendar).toHaveBeenCalledWith('google');
  });

  it('shows the server message when the sync is refused, inside the dialog', async () => {
    getCalendarStatus.mockResolvedValue(status(CONNECTED));
    syncCalendar.mockRejectedValue(httpError(409, 'Your Google connection has expired. Connect Google Calendar again.'));
    renderPage();
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Sync now' }));
    expect(await within(dialog).findByText(/Your Google connection has expired/)).toBeTruthy();
  });

  it('asks before disconnecting, says the events will be deleted, then disconnects', async () => {
    getCalendarStatus.mockResolvedValueOnce(status(CONNECTED)).mockResolvedValue(status());
    disconnectCalendar.mockResolvedValue({ removedEvents: 12, failedEvents: 0, revoked: true });
    renderPage();
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect' }));
    const confirm = await screen.findByRole('dialog', { name: 'Disconnect Google Calendar?' });
    expect(within(confirm).getByText(/The 12 events this app added are deleted from your Google Calendar/)).toBeTruthy();
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Google Calendar disconnected. 12 events removed from your calendar.')).toBeTruthy();
    expect(disconnectCalendar).toHaveBeenCalledWith('google');
  });

  it('tells the student when some events could not be removed', async () => {
    getCalendarStatus.mockResolvedValue(status(CONNECTED));
    disconnectCalendar.mockResolvedValue({ removedEvents: 10, failedEvents: 2, revoked: false });
    renderPage();
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect' }));
    const confirm = await screen.findByRole('dialog', { name: 'Disconnect Google Calendar?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText(/2 events could not be removed/)).toBeTruthy();
  });

  it('asks to connect again when Google refused the access', async () => {
    getCalendarStatus.mockResolvedValue(status(googleRow({ connected: true, needsReconnect: true, status: 'needs_reconnect' })));
    renderPage();
    const dialog = await openDialog();
    expect(await within(dialog).findByText('Your Google connection has expired')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Connect again' })).toBeTruthy();
  });

  it('says when sync is not set up on the server', async () => {
    getCalendarStatus.mockResolvedValue(status(googleRow({ configured: false })));
    renderPage();
    const dialog = await openDialog();
    expect(await within(dialog).findByText(/not set up on this server yet/)).toBeTruthy();
  });

  it('can be closed with Cancel', async () => {
    renderPage();
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('coming back from Google (REQ-116)', () => {
  it('connects once with the code and state, runs the first sync and cleans the address bar', async () => {
    connectCalendar.mockResolvedValue({ status: 'connected' });
    syncCalendar.mockResolvedValue({ created: 12, updated: 0, deleted: 0, total: 12, skipped: 0 });
    getCalendarStatus.mockResolvedValue(status(googleRow({ ...CONNECTED, changedSinceSync: false })));
    renderPage('/my-schedule?state=signed&code=one-time-code&scope=email');

    // The first sync's message follows (and replaces) "Google Calendar connected."
    expect(
      await screen.findByText('Your schedule is in Google Calendar: 12 classes (12 added, 0 updated).'),
    ).toBeTruthy();
    expect(syncCalendar).toHaveBeenCalledTimes(1);
    expect(connectCalendar).toHaveBeenCalledTimes(1);
    expect(connectCalendar).toHaveBeenCalledWith('google', { code: 'one-time-code', state: 'signed' });
    expect(lastLocation.search).toBe('');
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('shows why the connection failed inside the dialog', async () => {
    connectCalendar.mockRejectedValue(httpError(400, 'This Google Calendar sign-in has expired. Connect again.'));
    renderPage('/my-schedule?state=old&code=c');
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/sign-in has expired/)).toBeTruthy();
    expect(syncCalendar).not.toHaveBeenCalled();
  });

  it('says nothing changed when the student cancelled at Google', async () => {
    renderPage('/my-schedule?state=s&error=access_denied');
    expect(await screen.findByText('Google access was not given. Nothing was changed.')).toBeTruthy();
    expect(connectCalendar).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(lastLocation.search).toBe('');
  });
});

describe('syncMessage (REQ-116)', () => {
  it('names the counts in plain words', () => {
    expect(syncMessage({ total: 1, created: 1, updated: 0, deleted: 0 })).toBe(
      'Your schedule is in Google Calendar: 1 class (1 added, 0 updated).',
    );
    expect(syncMessage({ total: 3, created: 0, updated: 3, deleted: 1 })).toBe(
      'Your schedule is in Google Calendar: 3 classes (0 added, 3 updated, 1 removed).',
    );
  });
});
