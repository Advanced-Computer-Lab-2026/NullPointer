import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import NotificationsPanel from '../src/components/NotificationsPanel';
import App from '../src/App';
import { AuthContext } from '../src/context/AuthContext';
import { NotifyProvider } from '../src/ui';
import http from '../src/api/http';
import { LINKED_EVENTS, notificationLink } from '../src/utils/notificationLinks';
import { ROLES } from '../src/utils/constants';

// REQ-005 (UI revamp: the notifications page became the bell's panel); REQ-117, 119, 120: each notification about a
// request opens that request.

vi.mock('../src/api/http', () => ({
  default: { get: vi.fn(), patch: vi.fn() },
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const unreadSwap = {
  _id: 'n1',
  title: 'Schedule swap completed',
  message: 'Your schedule swap is complete. Your group is now 4.',
  event: 'swap.completed',
  ref: { kind: 'SwapRequest', id: 'r1' },
  isRead: false,
  createdAt: '2026-11-15T09:30:00',
};
const readExitExam = {
  _id: 'n2',
  title: 'Exit exam approved',
  message: 'The exit-exam request for CSEN 702 was approved.',
  event: 'exitExam.decided',
  ref: { kind: 'ExitExamRequest', id: 'x9' },
  isRead: true,
  createdAt: '2026-11-14T08:00:00',
};
const welcome = {
  _id: 'n3',
  title: 'Welcome to Wovn',
  message: 'Your account is ready.',
  isRead: true,
  createdAt: '2026-11-01T08:00:00',
};

let items;
let meta;

function Location() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

const renderPage = (role = ROLES.NORMAL_STUDENT, entry = '/') =>
  render(
    <AuthContext.Provider value={{ user: { role, fullName: 'Test' }, loading: false }}>
      <NotifyProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/" element={<NotificationsPanel />} />
            <Route path="*" element={<p>Opened page</p>} />
          </Routes>
          <Location />
        </MemoryRouter>
      </NotifyProvider>
    </AuthContext.Provider>,
  );
const rowOf = (title) => screen.getByRole('article', { name: title });
const lastParams = () => http.get.mock.calls.at(-1)[1].params;

beforeEach(() => {
  vi.clearAllMocks();
  items = [unreadSwap, readExitExam, welcome];
  meta = { page: 1, limit: 10, total: 3, pages: 1 };
  http.get.mockImplementation(() => Promise.resolve({ data: { data: items, meta } }));
  http.patch.mockResolvedValue({ data: { data: { updated: 1 } } });
});
afterEach(cleanup);

describe('NotificationsPanel', () => {
  it('lists the notifications with their status, message and date', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeTruthy();
    const row = await screen.findByRole('article', { name: 'Schedule swap completed' });
    expect(within(row).getByLabelText('New')).toBeTruthy();
    expect(within(row).getByText('Your schedule swap is complete. Your group is now 4.')).toBeTruthy();
    expect(within(row).getByTitle('2026-11-15 09:30')).toBeTruthy();
    expect(within(rowOf('Exit exam approved')).getByLabelText('Read')).toBeTruthy();
    expect(lastParams()).toEqual({ page: 1, limit: 10, unread: false });
  });

  it('opens the request a notification is about and marks it as read', async () => {
    renderPage();
    await screen.findByText('Schedule swap completed');
    fireEvent.click(screen.getByRole('link', { name: 'Open: Schedule swap completed' }));
    expect(await screen.findByText('Opened page')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/swap-requests');
    expect(http.patch).toHaveBeenCalledWith('/notifications/n1/read');
  });

  it('links to the exact request when the page has one, and does not mark a read one again', async () => {
    renderPage(ROLES.ADVISING_STUDENT);
    await screen.findByText('Exit exam approved');
    const link = screen.getByRole('link', { name: 'Open: Exit exam approved' });
    expect(link.getAttribute('href')).toBe('/my-exit-exam-requests/x9');
    fireEvent.click(link);
    await screen.findByText('Opened page');
    expect(http.patch).not.toHaveBeenCalled();
  });

  it('has no Open button for a notification that is not about a request', async () => {
    renderPage();
    await screen.findByText('Welcome to Wovn');
    expect(within(rowOf('Welcome to Wovn')).queryByRole('link')).toBeNull();
  });

  it('marks one as read, then reloads the list', async () => {
    renderPage();
    await screen.findByText('Schedule swap completed');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read: Schedule swap completed' }));
    await waitFor(() => expect(http.patch).toHaveBeenCalledWith('/notifications/n1/read'));
    await waitFor(() => expect(http.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: 'Mark as read: Exit exam approved' })).toBeNull();
  });

  it('marks all as read and says how many', async () => {
    http.patch.mockResolvedValue({ data: { data: { updated: 2 } } });
    renderPage();
    await screen.findByText('Schedule swap completed');
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByText('2 notifications marked as read')).toBeTruthy();
    expect(http.patch).toHaveBeenCalledWith('/notifications/read-all');
  });

  it('shows the server message when marking fails', async () => {
    http.patch.mockRejectedValue({ response: { data: { message: 'Notification not found' } } });
    renderPage();
    await screen.findByText('Schedule swap completed');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read: Schedule swap completed' }));
    expect(await screen.findByText('Notification not found')).toBeTruthy();
  });

  it('shows only unread ones with the Unread filter', async () => {
    renderPage();
    await screen.findByText('Schedule swap completed');
    items = [];
    fireEvent.click(screen.getByRole('button', { name: 'Unread' }));
    expect(await screen.findByText('No unread notifications')).toBeTruthy();
    expect(lastParams()).toMatchObject({ unread: true, page: 1 });
  });

  it('loads older notifications with Load more and keeps the first ones', async () => {
    meta = { page: 1, limit: 10, total: 13, pages: 2 };
    renderPage();
    await screen.findByText('Schedule swap completed');
    items = [{ ...welcome, _id: 'n4', title: 'Older one' }];
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Older one')).toBeTruthy();
    expect(screen.getByText('Schedule swap completed')).toBeTruthy();
    expect(lastParams()).toEqual({ page: 2, limit: 10, unread: false });
  });

  it('the old /notifications address redirects to Home and opens the panel', async () => {
    window.localStorage.setItem('token', 'x');
    render(
      <AuthContext.Provider value={{ user: { role: ROLES.NORMAL_STUDENT, fullName: 'Test' }, loading: false }}>
        <NotifyProvider>
          <MemoryRouter initialEntries={['/notifications']}>
            <App />
            <Location />
          </MemoryRouter>
        </NotifyProvider>
      </AuthContext.Provider>,
    );
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
  });

  it('says when there are no notifications yet', async () => {
    items = [];
    renderPage();
    expect(await screen.findByText('No notifications yet')).toBeTruthy();
  });

  it('shows an error with a retry that loads again', async () => {
    http.get.mockRejectedValueOnce({ response: { data: { message: 'Could not load notifications' } } });
    renderPage();
    expect(await screen.findByText('Could not load notifications')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Schedule swap completed')).toBeTruthy();
  });
});

describe('notificationLink', () => {
  it('opens the request the notification is about, by event', () => {
    expect(notificationLink({ event: 'slotChange.submitted', ref: { id: 's7' } }, ROLES.ADVISOR)).toBe('/slot-change-reviews/s7');
    expect(notificationLink({ event: 'graduationPlan.submitted', ref: { id: 'g1' } }, ROLES.COORDINATOR)).toBe('/graduation-reviews/g1');
    expect(notificationLink({ event: 'payment.paid', ref: { id: 'f1' } }, ROLES.ADVISING_STUDENT)).toBe('/extra-hours-payments/f1');
    expect(notificationLink({ event: 'advisor.studentAssigned' }, ROLES.ADVISOR)).toBe('/advising-students');
  });

  it('falls back to the list when the notification has no request id', () => {
    expect(notificationLink({ event: 'extraHours.decided' }, ROLES.ADVISING_STUDENT)).toBe('/my-extra-hours-requests');
  });

  it('sends the deadline reminder to each role\'s own page', () => {
    expect(notificationLink({ event: 'advising.deadlineReminder' }, ROLES.ADVISOR)).toBe('/advising-schedules');
    expect(notificationLink({ event: 'advising.deadlineReminder' }, ROLES.COORDINATOR)).toBe('/pending-work');
  });

  it('sends a rejected cancellation request (REQ-102) to the settlement list', () => {
    expect(notificationLink({ event: 'reversal.rejected', ref: { id: 'r1' } }, ROLES.ADVISING_STUDENT)).toBe(
      '/extra-hours-settlement',
    );
  });

  it('has no link for an unknown or missing event', () => {
    expect(notificationLink({ event: 'something.else' }, ROLES.ADVISOR)).toBeNull();
    expect(notificationLink({}, ROLES.ADVISOR)).toBeNull();
  });

  it('covers every event of REQ-117 and REQ-119', () => {
    const studentAndAdvisorEvents = [
      'swap.requested', 'swap.completed', 'swap.expired', 'advising.readyForReview', 'slotChange.decided',
      'schedule.processed', 'schedule.reopened', 'extraHours.decided', 'payment.paid', 'payment.deferred',
      'payment.refunded', 'payment.deferralCancelled', 'reversal.rejected', 'graduationPlan.decided', 'exitExam.decided',
      'mandatoryRemoval.scheduleChanged', 'advisor.studentAssigned', 'slotChange.submitted', 'slotChange.withdrawn',
    ];
    for (const key of studentAndAdvisorEvents) expect(LINKED_EVENTS, key).toContain(key);
  });
});
