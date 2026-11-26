import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import OpenSwapRequestsPage from '../src/pages/swapRequests/OpenSwapRequestsPage';
import NewSwapRequestPage from '../src/pages/swapRequests/NewSwapRequestPage';
import { NotifyProvider } from '../src/ui';
import { getSwapDestinations, getSwapTerms } from '../src/api/swapDestinations';
import {
  completeSwapRequest,
  createSwapRequest,
  getCurrentSwapRequest,
  listEligibleSwapRequests,
} from '../src/api/swapRequests';

// QA extras for REQ-036 and REQ-037: the View schedule column, the own-request wording, the friendly route error and
// the renamed button on the New swap request page.

vi.mock('../src/api/swapDestinations', () => ({
  getSwapTerms: vi.fn(),
  getSwapDestinations: vi.fn(),
}));
vi.mock('../src/api/swapRequests', () => ({
  completeSwapRequest: vi.fn(),
  listEligibleSwapRequests: vi.fn(),
  getCurrentSwapRequest: vi.fn(),
  createSwapRequest: vi.fn(),
}));

const TERM = { _id: 't1', academicYear: '2026/2027', season: 'Winter', groupNumber: 2 };
const REQUEST = {
  _id: 'r1',
  desiredGroups: [2],
  courseCodes: ['CSEN 701'],
  createdAt: '2026-11-01T10:00:00.000Z',
  requesterGroup: { groupNumber: 1, major: 'CS', semester: 7, sessions: [] },
};

beforeEach(() => {
  vi.resetAllMocks();
  getSwapTerms.mockResolvedValue([TERM]);
  listEligibleSwapRequests.mockResolvedValue({
    items: [REQUEST],
    meta: { page: 1, limit: 20, total: 1, pages: 1 },
  });
});

const renderOpen = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <OpenSwapRequestsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

describe('OpenSwapRequestsPage QA extras', () => {
  it('shows View schedule, then Viewing once the row is selected', async () => {
    renderOpen();
    const button = await screen.findByRole('button', { name: 'View schedule' });
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: 'Viewing' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'View schedule' })).toBeNull();
  });

  it('never shows requester identity fields', async () => {
    renderOpen();
    await screen.findByText('Group 1');
    expect(screen.queryByText(/@student\.guc/i)).toBeNull();
  });

  it('says the own request was closed only when the server says so', async () => {
    completeSwapRequest.mockResolvedValue({ newGroup: 1, closedOwnRequest: false });
    renderOpen();
    fireEvent.click(await screen.findByText('Group 1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Take this request' }));
    const dialog = await screen.findByRole('dialog', { name: 'Take this swap request?' });
    expect(within(dialog).getByText(/open swap request of your own/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take request' }));
    expect(await screen.findByText('Swap completed. You are now in group 1.')).toBeTruthy();
    expect(screen.queryByText(/Your own swap request was closed/)).toBeNull();
  });

  it('shows plain words, not "Route not found", when the list route is missing', async () => {
    listEligibleSwapRequests.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 404,
        data: { success: false, message: 'Route not found: GET /api/swap-requests/eligible' },
      }),
    );
    renderOpen();
    expect(await screen.findByText(/This page is not available yet/)).toBeTruthy();
    expect(screen.queryByText(/Route not found/)).toBeNull();
  });

  it('shows plain words, not "Route not found", when taking a request hits a missing route', async () => {
    completeSwapRequest.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 404,
        data: { success: false, message: 'Route not found: POST /api/swap-requests/r1/complete' },
      }),
    );
    renderOpen();
    fireEvent.click(await screen.findByText('Group 1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Take this request' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take request' }));
    expect(await screen.findByText(/This page is not available yet/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Route not found/)).toBeNull());
  });
});

describe('Swap groups page (QA)', () => {
  // UI revamp: the destinations are on this page, so there is no link to a separate destinations page any more.
  it('shows the groups on the same page and has no link to a separate destinations page', async () => {
    getSwapDestinations.mockResolvedValue({
      term: TERM,
      currentGroup: { templateId: 'g1', groupNumber: 1, courseCodes: [], sessions: [] },
      destinations: [],
    });
    getCurrentSwapRequest.mockResolvedValue({
      term: { ...TERM, swapDeadline: '2099-01-01T10:00:00.000Z' },
      deadlinePassed: false,
      request: null,
    });
    createSwapRequest.mockResolvedValue({});
    render(
      <MemoryRouter>
        <NotifyProvider>
          <NewSwapRequestPage />
        </NotifyProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Groups you can swap into')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'See groups you can swap into' })).toBeNull();
  });
});
