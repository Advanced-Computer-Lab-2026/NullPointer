import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import OpenSwapRequestsPage from '../src/pages/swapRequests/OpenSwapRequestsPage';
import { NotifyProvider } from '../src/ui';
import { getSwapTerms } from '../src/api/swapDestinations';
import { completeSwapRequest, listEligibleSwapRequests } from '../src/api/swapRequests';

// REQ-036 and REQ-037: the Open swap requests page (view and take a request). The eligibility and swap rules are
// tested in server/tests/swap-requests.test.js.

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
  desiredGroups: [2, 3],
  courseCodes: ['CSEN 701', 'CSEN 702'],
  createdAt: '2026-11-01T10:00:00.000Z',
  requesterGroup: {
    groupNumber: 1,
    major: 'CS',
    semester: 7,
    sessions: [
      {
        slotId: 's1',
        courseCode: 'CSEN 701',
        slotType: 'lecture',
        day: 'Sunday',
        startTime: '08:15',
        endTime: '09:45',
        room: 'H5',
      },
    ],
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  getSwapTerms.mockResolvedValue([TERM]);
  listEligibleSwapRequests.mockResolvedValue({
    items: [REQUEST],
    meta: { page: 1, limit: 20, total: 1, pages: 1 },
  });
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <OpenSwapRequestsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

describe('OpenSwapRequestsPage (REQ-036)', () => {
  it('closes the schedule card with the Close button and can open it again', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('Group 1'));
    expect(await screen.findByText('Group 1 schedule')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Group 1 schedule')).toBeNull();
    // The request list is still there, and a second click opens the card again.
    fireEvent.click(screen.getByText('Group 1'));
    expect(await screen.findByText('Group 1 schedule')).toBeTruthy();
  });

  it('lists the eligible requests for the student group and term', async () => {
    renderPage();
    expect(await screen.findByText('Group 1')).toBeTruthy();
    expect(screen.getByText('CS, semester 7')).toBeTruthy();
    expect(screen.getByText('2, 3')).toBeTruthy();
    expect(screen.getByText(/Your group: 2 \(2026\/2027 Winter\)/)).toBeTruthy();
    expect(listEligibleSwapRequests).toHaveBeenCalledWith({ term: 't1', page: 1 });
  });

  it('shows the requester group schedule when a request is selected', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('Group 1'));
    expect(await screen.findByText('Group 1 schedule')).toBeTruthy();
    expect(screen.getByText('CSEN 701, CSEN 702')).toBeTruthy();
    // The weekly calendar renders a phone and a desktop layout, so the session appears more than once.
    expect(screen.getAllByText('CSEN 701').length).toBeGreaterThan(0);
  });

  it('says when there is no request the student can take', async () => {
    listEligibleSwapRequests.mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderPage();
    expect(await screen.findByText('No requests you can take')).toBeTruthy();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    listEligibleSwapRequests.mockRejectedValueOnce(new Error('offline'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Group 1')).toBeTruthy();
    await waitFor(() => expect(listEligibleSwapRequests).toHaveBeenCalledTimes(2));
  });

  it('says what to do when the student has no schedule yet', async () => {
    getSwapTerms.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No schedule yet')).toBeTruthy();
    expect(listEligibleSwapRequests).not.toHaveBeenCalled();
  });

  it('shows a term picker only when the student has several terms', async () => {
    renderPage();
    await screen.findByText('Group 1');
    expect(screen.queryByRole('combobox', { name: 'Term' })).toBeNull();
  });
});

describe('OpenSwapRequestsPage: take a request (REQ-037)', () => {
  // Opens the request's card, presses Take this request and returns the confirmation dialog.
  async function openConfirm() {
    renderPage();
    fireEvent.click(await screen.findByText('Group 1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Take this request' }));
    return screen.findByRole('dialog', { name: 'Take this swap request?' });
  }

  it('asks first, saying what will happen, then completes the swap and reloads', async () => {
    completeSwapRequest.mockResolvedValue({ _id: 'r1', status: 'completed', newGroup: 1 });
    const dialog = await openConfirm();
    expect(within(dialog).getByText(/from group 2 into group 1/)).toBeTruthy();
    expect(completeSwapRequest).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Take request' }));
    await waitFor(() => expect(completeSwapRequest).toHaveBeenCalledWith('r1'));
    expect(await screen.findByText('Swap completed. You are now in group 1.')).toBeTruthy();
    // The terms (the student's new group) and the list are loaded again.
    await waitFor(() => expect(getSwapTerms).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(listEligibleSwapRequests.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
  });

  it("warns that the student's own open request is closed, and says so when it was", async () => {
    completeSwapRequest.mockResolvedValue({
      _id: 'r1',
      status: 'completed',
      newGroup: 1,
      closedOwnRequest: true,
    });
    const dialog = await openConfirm();
    expect(
      within(dialog).getByText(/open swap request of your own for this term, it is closed/),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Take request' }));
    expect(
      await screen.findByText(
        'Swap completed. You are now in group 1. Your own swap request was closed.',
      ),
    ).toBeTruthy();
  });

  it('does nothing when the student cancels', async () => {
    const dialog = await openConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(completeSwapRequest).not.toHaveBeenCalled();
  });

  it('shows the server reason when someone else took the request first', async () => {
    completeSwapRequest.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 409,
        data: { success: false, message: 'This swap request is no longer open' },
      }),
    );
    const dialog = await openConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take request' }));
    expect(await screen.findByText('This swap request is no longer open')).toBeTruthy();
    await waitFor(() =>
      expect(listEligibleSwapRequests.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
  });
});
