import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SwapMarketPage from '../src/pages/swapMarket/SwapMarketPage';
import {
  getSwapMarketOverview,
  listSwapMarketTerms,
  listSwapMatches,
  runSwapMatching,
} from '../src/api/swapMarket';
import { NotifyProvider } from '../src/ui';
import { defaultTermId, runSummary } from '../src/pages/swapMarket/swapMarketOptions';

// Sprint 3, Smart Swap Marketplace, SM-08: the Coordinator's swap marketplace page.
vi.mock('../src/api/swapMarket', () => ({
  getSwapMarketOverview: vi.fn(),
  listSwapMarketTerms: vi.fn(),
  listSwapMatches: vi.fn(),
  runSwapMatching: vi.fn(),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const FUTURE = '2099-01-01T00:00:00.000Z';
const terms = [
  {
    _id: 't-old',
    academicYear: '2025/2026',
    season: 'Spring',
    swapDeadline: '2026-03-01T00:00:00.000Z',
    termStart: '2026-02-01',
  },
  {
    _id: 't-now',
    academicYear: '2026/2027',
    season: 'Winter',
    swapDeadline: FUTURE,
    termStart: '2026-09-01',
  },
];
const overview = {
  term: { _id: 't-now', academicYear: '2026/2027', season: 'Winter', swapDeadline: FUTURE },
  totals: {
    searching: 4,
    onHold: 3,
    pendingMatches: 1,
    completedMatches: 2,
    completedDirect: 1,
    completedCycles: 1,
    studentsMoved: 5,
    cancelledMatches: 1,
    expiredMatches: 0,
  },
  lastSweepAt: null,
};
const match = {
  _id: 'm1',
  type: 'cycle3',
  status: 'pending',
  createdAt: '2026-12-07T08:00:00.000Z',
  expiresAt: '2026-12-08T08:00:00.000Z',
  members: [
    {
      studentId: '58-1001',
      fullName: 'Sara Ali',
      fromGroup: 1,
      toGroup: 2,
      rank: 1,
      confirmed: true,
      autoAccepted: false,
      state: 'confirmed',
    },
    {
      studentId: '58-1002',
      fullName: 'Omar Adel',
      fromGroup: 2,
      toGroup: 3,
      rank: 2,
      confirmed: false,
      autoAccepted: true,
      state: 'waiting',
    },
    {
      studentId: '58-1003',
      fullName: 'Mona Saad',
      fromGroup: 3,
      toGroup: 1,
      rank: 1,
      confirmed: false,
      autoAccepted: false,
      state: 'waiting',
    },
  ],
};

const renderPage = (url = '/swap-marketplace') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/swap-marketplace" element={<SwapMarketPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

describe('swapMarketOptions', () => {
  it('opens the term with the nearest swap deadline still ahead, otherwise the newest', () => {
    expect(defaultTermId(terms, new Date('2026-12-07'))).toBe('t-now');
    expect(defaultTermId(terms.slice(0, 1), new Date('2026-12-07'))).toBe('t-old');
    expect(defaultTermId([])).toBe('');
  });

  it('summarises a run', () => {
    expect(runSummary({ created: 0, closed: 0 })).toBe('Matching ran. No new matches were found');
    expect(runSummary({ created: 2, completed: 1, closed: 1 })).toBe(
      'Matching ran: 2 new matches, 1 completed at once, 1 outdated entry closed',
    );
  });
});

describe('SwapMarketPage (SM-08)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listSwapMarketTerms.mockResolvedValue(terms);
    getSwapMarketOverview.mockResolvedValue(overview);
    listSwapMatches.mockResolvedValue({
      items: [match],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    runSwapMatching.mockResolvedValue({ created: 1, completed: 0, closed: 0 });
  });

  it('shows the totals and the matches of the default term', async () => {
    renderPage();
    expect(await screen.findByText('Sara Ali')).toBeTruthy();
    expect(getSwapMarketOverview).toHaveBeenCalledWith('t-now');
    expect(listSwapMatches).toHaveBeenCalledWith({
      term: 't-now',
      status: undefined,
      type: undefined,
      page: 1,
    });
    expect(screen.getByRole('heading', { name: 'Swap marketplace' })).toBeTruthy();
    expect(screen.getByText('1 direct swap, 1 double switch')).toBeTruthy();
    expect(screen.getByText('Plus 3 in a pending match')).toBeTruthy();
    expect(screen.getByText('Double switch')).toBeTruthy();
    expect(screen.getByText('group 2 → 3 · auto switch')).toBeTruthy();
    expect(screen.queryByText(/choice #/)).toBeNull();
    expect(screen.getByLabelText('Confirmed')).toBeTruthy();
    expect(screen.getAllByLabelText('Not confirmed yet')).toHaveLength(2);
    expect(screen.getByText('Pending')).toBeTruthy();
  });

  it('filters the matches by status', async () => {
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(
      within(await screen.findByRole('listbox')).getByRole('option', { name: 'Completed' }),
    );
    await waitFor(() =>
      expect(listSwapMatches).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'completed' }),
      ),
    );
  });

  it('runs matching now, reports the result and reloads', async () => {
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.click(screen.getByRole('button', { name: 'Run matching now' }));
    await waitFor(() => expect(runSwapMatching).toHaveBeenCalledWith('t-now'));
    expect(await screen.findByText('Matching ran: 1 new match')).toBeTruthy();
    await waitFor(() => expect(getSwapMarketOverview).toHaveBeenCalledTimes(2));
  });

  it('shows the server message when running fails', async () => {
    runSwapMatching.mockRejectedValue({ response: { data: { message: 'Term not found' } } });
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.click(screen.getByRole('button', { name: 'Run matching now' }));
    expect(await screen.findByText('Term not found')).toBeTruthy();
  });

  it('disables Run matching now after the swap deadline', async () => {
    getSwapMarketOverview.mockResolvedValue({
      ...overview,
      term: { ...overview.term, swapDeadline: '2020-01-01T00:00:00.000Z' },
    });
    renderPage();
    expect(await screen.findByText(/swap deadline passed/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Run matching now' }).disabled).toBe(true);
  });

  it('says so when there are no terms', async () => {
    listSwapMarketTerms.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No terms yet')).toBeTruthy();
    expect(getSwapMarketOverview).not.toHaveBeenCalled();
  });

  it('shows an empty state when there are no matches yet', async () => {
    listSwapMatches.mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderPage();
    expect(await screen.findByText('No matches yet')).toBeTruthy();
  });
});
