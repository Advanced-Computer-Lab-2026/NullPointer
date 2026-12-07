import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import JoinSwapMarketPage from '../src/pages/swapMarket/JoinSwapMarketPage';
import MySwapPage from '../src/pages/swapMarket/MySwapPage';
import SwapMatchPage from '../src/pages/swapMarket/SwapMatchPage';
import {
  confirmSwapMatch,
  declineSwapMatch,
  getEligibleSwapGroups,
  getMySwapEntry,
  getMySwapMatch,
  joinSwapMarket,
  updateMySwapEntry,
  withdrawMySwapEntry,
} from '../src/api/swapMarket';
import { getSwapTerms } from '../src/api/swapDestinations';
import { NotifyProvider } from '../src/ui';
import {
  entryChip,
  entryStep,
  eventLabel,
  move,
  timeLeft,
} from '../src/pages/swapMarket/studentSwapOptions';
import { notificationLink } from '../src/utils/notificationLinks';

// Sprint 3, Smart Swap Marketplace: the normal student's pages. SM-01 and SM-02 join and edit, SM-07 My swap,
// SM-04 the match page.
vi.mock('../src/api/swapMarket', () => ({
  getEligibleSwapGroups: vi.fn(),
  getMySwapEntry: vi.fn(),
  joinSwapMarket: vi.fn(),
  updateMySwapEntry: vi.fn(),
  withdrawMySwapEntry: vi.fn(),
  getMySwapMatch: vi.fn(),
  confirmSwapMatch: vi.fn(),
  declineSwapMatch: vi.fn(),
}));
vi.mock('../src/api/swapDestinations', () => ({ getSwapTerms: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const FUTURE = '2099-01-01T00:00:00.000Z';
const term = { _id: 't1', academicYear: '2026/2027', season: 'Winter', swapDeadline: FUTURE };
const session = (courseCode, day) => ({
  courseCode,
  day,
  startTime: '08:15',
  endTime: '09:45',
  slotType: 'lecture',
  room: 'C3.201',
});
const currentGroup = {
  templateId: 'g1',
  groupNumber: 1,
  major: 'MET',
  semester: 5,
  sessions: [session('CSEN501', 'Sunday')],
};
const g2 = { templateId: 'g2', groupNumber: 2, major: 'MET', semester: 5, sessions: [session('CSEN501', 'Monday')] };
const g4 = { templateId: 'g4', groupNumber: 4, major: 'MET', semester: 5, sessions: [session('CSEN501', 'Tuesday')] };
const eligible = (overrides = {}) => ({
  term,
  deadlinePassed: false,
  scheduleProcessed: true,
  hasOpenSwapRequest: false,
  activeEntryId: null,
  currentGroup,
  destinations: [g2, g4],
  ...overrides,
});

const entry = (overrides = {}) => ({
  _id: 'e1',
  term,
  status: 'searching',
  displayStatus: 'searching',
  fromGroup: 1,
  preferences: [
    { templateId: 'g2', groupNumber: 2, rank: 1, autoAccept: false },
    { templateId: 'g4', groupNumber: 4, rank: 2, autoAccept: true },
  ],
  currentMatch: null,
  demand: { wantMyGroup: 1, inGroupsIWant: 0 },
  history: [{ event: 'joined', at: '2026-12-07T08:00:00.000Z', match: null, note: '' }],
  createdAt: '2026-12-07T08:00:00.000Z',
  updatedAt: '2026-12-07T08:00:00.000Z',
  ...overrides,
});

const pendingMatch = (me = {}) => ({
  _id: 'm1',
  type: 'cycle3',
  status: 'pending',
  expiresAt: new Date(Date.now() + 5 * 60 * 60 * 1000 + 30 * 60 * 1000).toISOString(),
  membersCount: 3,
  confirmedCount: 1,
  cancelReason: null,
  me: { fromGroup: 1, toGroup: 2, rank: 1, confirmed: false, autoAccepted: false, ...me },
  groups: { current: currentGroup, next: g2 },
});

const renderAt = (url) =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/swap-market" element={<MySwapPage />} />
          <Route path="/swap-market/join" element={<JoinSwapMarketPage />} />
          <Route path="/swap-market/matches/:id" element={<SwapMatchPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  getSwapTerms.mockResolvedValue([{ ...term, groupNumber: 1 }]);
  getEligibleSwapGroups.mockResolvedValue(eligible());
  getMySwapEntry.mockResolvedValue(null);
});

describe('studentSwapOptions', () => {
  it('maps every student status to a chip and a step', () => {
    expect(entryChip('match_found')).toEqual({ status: 'pending', label: 'Match found' });
    expect(entryChip('waiting_for_others').label).toBe('Waiting for others');
    expect(entryStep('completed')).toEqual({ activeStep: 4, failed: false });
    expect(entryStep('expired').failed).toBe(true);
  });

  it('words the timeline and the countdown', () => {
    expect(eventLabel({ event: 'confirmed', note: 'Auto-accepted' })).toBe('Confirmed automatically');
    expect(eventLabel({ event: 'released', note: '' })).toBe('Match cancelled, back to searching');
    const now = Date.parse('2026-12-07T10:00:00Z');
    expect(timeLeft('2026-12-07T15:20:00Z', now)).toBe('5 h 20 min left');
    expect(timeLeft('2026-12-07T09:00:00Z', now)).toBe('Time is up');
  });

  it('moves a ranked group up and down', () => {
    expect(move(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(move(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
  });

  it('links marketplace notifications to the match page or My swap', () => {
    expect(notificationLink({ event: 'swapMarket.matchFound', ref: { id: 'm1' } })).toBe(
      '/swap-market/matches/m1',
    );
    expect(notificationLink({ event: 'swapMarket.entryClosed', ref: { id: 'e1' } })).toBe(
      '/swap-market',
    );
  });
});

describe('JoinSwapMarketPage (SM-01, SM-02)', () => {
  it('ranks groups, ticks auto-accept, reorders and joins', async () => {
    joinSwapMarket.mockResolvedValue(entry());
    renderAt('/swap-market/join');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Group 2 (MET, semester 5)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Group 4 (MET, semester 5)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Group 4 (MET, semester 5) up' }));
    const ranking = screen.getByRole('list', { name: 'Your ranked groups' });
    const boxes = within(ranking).getAllByRole('checkbox');
    fireEvent.click(boxes[1]); // auto-accept for group 2, now #2
    fireEvent.click(screen.getByRole('button', { name: 'Join marketplace' }));
    await waitFor(() =>
      expect(joinSwapMarket).toHaveBeenCalledWith({
        term: 't1',
        preferences: [
          { templateId: 'g4', autoAccept: false },
          { templateId: 'g2', autoAccept: true },
        ],
      }),
    );
    expect(await screen.findByText(/You joined the swap marketplace/)).toBeTruthy();
  });

  it('shows the week of a group before adding it', async () => {
    renderAt('/swap-market/join');
    fireEvent.click(
      await screen.findByRole('button', { name: 'View the week of Group 4 (MET, semester 5)' }),
    );
    expect(screen.getByRole('heading', { name: 'Group 4 (MET, semester 5)' })).toBeTruthy();
  });

  it('asks for at least one group', async () => {
    renderAt('/swap-market/join');
    fireEvent.click(await screen.findByRole('button', { name: 'Join marketplace' }));
    expect(await screen.findByText('Add at least one group to your ranking')).toBeTruthy();
    expect(joinSwapMarket).not.toHaveBeenCalled();
  });

  it('edits a searching entry, starting from the saved ranking', async () => {
    getMySwapEntry.mockResolvedValue(entry());
    updateMySwapEntry.mockResolvedValue(entry());
    renderAt('/swap-market/join');
    expect(await screen.findByRole('heading', { name: 'Edit my swap groups' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Group 2 (MET, semester 5)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(updateMySwapEntry).toHaveBeenCalledWith({
        preferences: [{ templateId: 'g4', autoAccept: true }],
      }),
    );
  });

  it('explains why a student with an open swap request cannot join', async () => {
    getEligibleSwapGroups.mockResolvedValue(eligible({ hasOpenSwapRequest: true }));
    renderAt('/swap-market/join');
    expect(await screen.findByText('You have an open swap request')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join marketplace' })).toBeNull();
  });

  it('shows the server reason when joining fails', async () => {
    joinSwapMarket.mockRejectedValue({
      response: { data: { message: 'The swap deadline for 2026/2027 Winter has passed' } },
    });
    renderAt('/swap-market/join');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Group 2 (MET, semester 5)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Join marketplace' }));
    expect(
      (await screen.findAllByText('The swap deadline for 2026/2027 Winter has passed')).length,
    ).toBeGreaterThan(0);
  });
});

describe('MySwapPage (SM-07)', () => {
  it('invites a student who never joined', async () => {
    renderAt('/swap-market');
    expect(await screen.findByText('You are not in the swap marketplace')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join the marketplace' })).toBeTruthy();
  });

  it('shows Searching with the demand counts, the ranking and the timeline', async () => {
    getMySwapEntry.mockResolvedValue(entry());
    renderAt('/swap-market');
    expect(await screen.findByText(/1 student currently want your group/)).toBeTruthy();
    expect(screen.getAllByText('Searching').length).toBeGreaterThan(0);
    expect(screen.getByText('Switch without asking')).toBeTruthy();
    expect(screen.getByText('Joined the marketplace')).toBeTruthy();
  });

  it('points to the match when one is found', async () => {
    getMySwapEntry.mockResolvedValue(
      entry({
        status: 'on_hold',
        displayStatus: 'match_found',
        demand: null,
        currentMatch: {
          _id: 'm1',
          type: 'cycle3',
          toGroup: 2,
          rank: 1,
          confirmed: false,
          membersCount: 3,
          confirmedCount: 1,
          expiresAt: FUTURE,
        },
      }),
    );
    renderAt('/swap-market');
    expect(await screen.findByText(/A spot in group 2 \(your #1 choice\)/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open match' }).getAttribute('href')).toBe(
      '/swap-market/matches/m1',
    );
  });

  it('leaves the marketplace after a confirmation', async () => {
    getMySwapEntry.mockResolvedValue(entry());
    withdrawMySwapEntry.mockResolvedValue(entry({ status: 'withdrawn' }));
    renderAt('/swap-market');
    fireEvent.click(await screen.findByRole('button', { name: 'Leave marketplace' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave marketplace' }));
    await waitFor(() => expect(withdrawMySwapEntry).toHaveBeenCalled());
    expect(await screen.findByText('You left the swap marketplace')).toBeTruthy();
  });

  it('offers a retry when loading fails', async () => {
    getMySwapEntry.mockRejectedValue({ response: { data: { message: 'Server down' } } });
    renderAt('/swap-market');
    expect(await screen.findByText('Server down')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('SwapMatchPage (SM-04)', () => {
  it('shows the move, the choice, the type, the confirmations and the countdown', async () => {
    getMySwapMatch.mockResolvedValue(pendingMatch());
    renderAt('/swap-market/matches/m1');
    expect(await screen.findByRole('heading', { name: 'Group 2, your #1 choice' })).toBeTruthy();
    expect(screen.getByText('Group 1 → group 2')).toBeTruthy();
    expect(screen.getByText('1 of 3 students')).toBeTruthy();
    expect(screen.getByText('Double switch: three students move at once')).toBeTruthy();
    expect(screen.getByLabelText(/Time left: 5 h (29|30) min left/)).toBeTruthy();
    expect(screen.getByText('Now: group 1')).toBeTruthy();
    expect(screen.getByText('After: Group 2 (MET, semester 5)')).toBeTruthy();
  });

  it('confirms after a confirmation dialog', async () => {
    getMySwapMatch.mockResolvedValue(pendingMatch());
    confirmSwapMatch.mockResolvedValue({ status: 'pending' });
    renderAt('/swap-market/matches/m1');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm swap' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm swap' }));
    await waitFor(() => expect(confirmSwapMatch).toHaveBeenCalledWith('m1'));
    expect(await screen.findByText('You confirmed. We wait for the other students')).toBeTruthy();
  });

  it('declines and leaves the marketplace when the student chooses so', async () => {
    getMySwapMatch.mockResolvedValue(pendingMatch());
    declineSwapMatch.mockResolvedValue({ matchStatus: 'cancelled', entryStatus: 'withdrawn' });
    renderAt('/swap-market/matches/m1');
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText('Leave the marketplace'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline match' }));
    await waitFor(() =>
      expect(declineSwapMatch).toHaveBeenCalledWith('m1', { keepSearching: false }),
    );
  });

  it('waits for the others once confirmed (no second Confirm)', async () => {
    getMySwapMatch.mockResolvedValue(pendingMatch({ confirmed: true, confirmedAt: FUTURE }));
    renderAt('/swap-market/matches/m1');
    expect(await screen.findByText('Waiting for the other students')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm swap' })).toBeNull();
  });

  it('shows a completed swap', async () => {
    getMySwapMatch.mockResolvedValue({
      ...pendingMatch({ confirmed: true }),
      status: 'completed',
      completedAt: '2026-12-07T12:00:00.000Z',
      groups: null,
    });
    renderAt('/swap-market/matches/m1');
    expect(await screen.findByText('You are now in group 2')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Decline' })).toBeNull();
  });
});
