import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import MySwapRequestsPage from '../src/pages/swapRequests/MySwapRequestsPage';
import { NotifyProvider } from '../src/ui';
import { listMySwapRequests } from '../src/api/swapRequests';

// REQ-038: the My swap requests page. The server rules are tested in server/tests/my-swap-requests.test.js.

vi.mock('../src/api/swapRequests', () => ({
  listMySwapRequests: vi.fn(),
  getCurrentSwapRequest: vi.fn(),
  createSwapRequest: vi.fn(),
}));

const TERM = { _id: 't1', academicYear: '2026/2027', season: 'Winter' };
const WITHDRAWN = {
  _id: 'r1',
  role: 'requester',
  term: TERM,
  swapDeadline: '2026-11-15T21:59:00.000Z',
  fromGroup: 1,
  desiredGroups: [2, 3],
  courseCodes: ['CSEN 701', 'CSEN 702'],
  status: 'withdrawn',
  createdAt: '2026-11-05T10:00:00.000Z',
  completedAt: null,
  currentGroup: 1,
  history: [
    { status: 'open', at: '2026-11-05T10:00:00.000Z' },
    { status: 'withdrawn', at: '2026-11-06T10:00:00.000Z' },
  ],
};
const COMPLETED_FOR_OTHER = {
  ...WITHDRAWN,
  _id: 'r2',
  role: 'completer',
  desiredGroups: [2],
  status: 'completed',
  completedAt: '2026-11-04T12:00:00.000Z',
  currentGroup: 1,
};
const OPEN = {
  ...WITHDRAWN,
  _id: 'r3',
  status: 'open',
  history: [{ status: 'open', at: '2026-11-07T10:00:00.000Z' }],
};
const EXPIRED = { ...WITHDRAWN, _id: 'r4', status: 'expired' };
const page = (items) => ({
  items,
  meta: { page: 1, limit: 20, total: items.length, pages: items.length ? 1 : 0 },
});

beforeEach(() => {
  vi.resetAllMocks();
  listMySwapRequests.mockResolvedValue(page([OPEN, WITHDRAWN, COMPLETED_FOR_OTHER, EXPIRED]));
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <MySwapRequestsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

describe('MySwapRequestsPage (REQ-038)', () => {
  it('lists my submitted and completed requests with every status', async () => {
    renderPage();
    expect((await screen.findAllByText('You submitted it')).length).toBe(3);
    expect(screen.getAllByText('You completed it').length).toBe(1);
    for (const status of ['Open', 'Withdrawn', 'Completed', 'Expired']) {
      expect(screen.getAllByText(status).length).toBeGreaterThan(0);
    }
    expect(listMySwapRequests).toHaveBeenCalledWith({ page: 1 });
  });

  it('shows the group details and the status history of the selected request', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByText('Withdrawn'))[0]);
    expect(
      await screen.findByText('You withdrew it. Nobody can complete it any more.'),
    ).toBeTruthy();
    expect(screen.getByText('CSEN 701, CSEN 702')).toBeTruthy();
    expect(screen.getByText(/^Open 5 Nov 2026, .*, then Withdrawn 6 Nov 2026/)).toBeTruthy();
    expect(screen.getByText('Withdrawn on')).toBeTruthy();
    expect(screen.getByText(/^6 Nov 2026, \d\d:\d\d$/)).toBeTruthy();
    expect(screen.queryByText('Open until')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('You withdrew it. Nobody can complete it any more.')).toBeNull();
  });

  it('explains a request I completed for another student', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByText('You completed it'))[0]);
    expect(await screen.findByText('You took this request and moved into group 1.')).toBeTruthy();
    expect(screen.getByText('Completed on')).toBeTruthy();
  });

  it('shows Open until only for an open request, and Expired on for an expired one', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByText('Open'))[0]);
    expect(await screen.findByText('Open until')).toBeTruthy();
    fireEvent.click(screen.getAllByText('Expired')[0]);
    expect(await screen.findByText('Expired on')).toBeTruthy();
    expect(screen.queryByText('Open until')).toBeNull();
  });

  it('slides to the details when a request is pressed', async () => {
    const scrolled = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView(options) {
      scrolled.push(options);
    };
    try {
      renderPage();
      fireEvent.click((await screen.findAllByText('Expired'))[0]);
      await waitFor(() => expect(scrolled.length).toBe(1));
      expect(scrolled[0]).toMatchObject({ behavior: 'smooth', block: 'start' });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('says what the area is for and links to Request a swap when there are no requests', async () => {
    listMySwapRequests.mockResolvedValue(page([]));
    renderPage();
    expect(await screen.findByText('No swap requests yet')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Request a swap' }).length).toBeGreaterThan(0);
  });

  it('shows plain words and a retry when the list cannot be loaded', async () => {
    listMySwapRequests.mockRejectedValueOnce(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 404,
        data: { success: false, message: 'Route not found: GET /api/swap-requests' },
      }),
    );
    renderPage();
    expect(await screen.findByText('Could not load your swap requests')).toBeTruthy();
    expect(
      screen.getByText(
        'This page is not available yet. Try again later, or tell the team if it keeps happening.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Route not found/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect((await screen.findAllByText('You submitted it')).length).toBe(3);
  });
});
