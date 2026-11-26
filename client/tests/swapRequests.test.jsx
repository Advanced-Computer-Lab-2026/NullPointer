import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import NewSwapRequestPage from '../src/pages/swapRequests/NewSwapRequestPage';
import { NotifyProvider } from '../src/ui';
import { getSwapDestinations, getSwapTerms } from '../src/api/swapDestinations';
import {
  createSwapRequest,
  getCurrentSwapRequest,
  withdrawSwapRequest,
} from '../src/api/swapRequests';

// REQ-034, REQ-035 and REQ-039: the Swap groups page (UI revamp: the old Swap destinations page and the New swap
// request page are one page): browse the eligible groups, submit, and withdraw the open request. The server rules are
// tested in server/tests/swap-requests.test.js and server/tests/swap-destinations.test.js.

vi.mock('../src/api/swapDestinations', () => ({
  getSwapTerms: vi.fn(),
  getSwapDestinations: vi.fn(),
}));
vi.mock('../src/api/swapRequests', () => ({
  getCurrentSwapRequest: vi.fn(),
  createSwapRequest: vi.fn(),
  withdrawSwapRequest: vi.fn(),
}));

const TERM = { _id: 't1', academicYear: '2026/2027', season: 'Winter', groupNumber: 1 };
const group = (groupNumber) => ({
  templateId: `g${groupNumber}`,
  major: 'CS',
  semester: 5,
  groupNumber,
  courseCodes: ['CSEN 501', 'CSEN 502'],
  sessions: [],
});
const openWindow = {
  term: { ...TERM, swapDeadline: '2099-01-01T10:00:00.000Z' },
  deadlinePassed: false,
  request: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  getSwapTerms.mockResolvedValue([TERM]);
  getSwapDestinations.mockResolvedValue({
    term: TERM,
    currentGroup: group(1),
    destinations: [group(2), group(3)],
  });
  getCurrentSwapRequest.mockResolvedValue(openWindow);
});

const renderPage = (entry = '/swap-requests/new') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <NotifyProvider>
        <NewSwapRequestPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

describe('Swap groups: browsing the destinations (REQ-034)', () => {
  it('lists every eligible group number and shows the week of the group the student selects', async () => {
    getSwapDestinations.mockResolvedValue({
      term: TERM,
      currentGroup: group(1),
      destinations: [
        { ...group(2), sessions: [{ slotId: 'a', courseCode: 'CSEN 501', slotType: 'lecture', day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1' }] },
        group(3),
      ],
    });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Swap groups' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Your group 1 (current)' })).toBeTruthy();
    expect(getSwapDestinations).toHaveBeenCalledWith('t1');
    expect(screen.getByRole('button', { name: 'View the week of Group 2 (CS, semester 5)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View the week of Group 3 (CS, semester 5)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View the week of Group 2 (CS, semester 5)' }));
    expect(screen.getByRole('heading', { name: 'Group 2 (CS, semester 5)' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Weekly schedule' })).getByText('CSEN 501')).toBeTruthy();
  });

  it('reads the term from the URL (old /swap-destinations?term= links keep working)', async () => {
    const SPRING = { _id: 't2', academicYear: '2025/2026', season: 'Spring', groupNumber: 4 };
    getSwapTerms.mockResolvedValue([TERM, SPRING]);
    renderPage('/swap-requests/new?term=t2');
    await screen.findByRole('combobox', { name: 'Term' });
    await waitFor(() => expect(getSwapDestinations).toHaveBeenCalledWith('t2'));
  });

  it('still shows the groups, without checkboxes, while a request is open', async () => {
    getCurrentSwapRequest.mockResolvedValue({
      ...openWindow,
      request: { _id: 'r1', status: 'open', fromGroup: 1, desiredGroups: [2], term: TERM, createdAt: '2026-11-01T10:00:00.000Z' },
    });
    renderPage();
    expect(await screen.findByRole('button', { name: 'View the week of Group 2 (CS, semester 5)' })).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText('Requested')).toBeTruthy();
  });
});

describe('NewSwapRequestPage (REQ-035)', () => {
  it('shows the read-only current group and submits the chosen groups after confirmation', async () => {
    createSwapRequest.mockResolvedValue({ _id: 'r1', status: 'open' });
    renderPage();

    expect(await screen.findByText('Your current group')).toBeTruthy();
    expect(screen.getByText('CSEN 501, CSEN 502')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByText('Choose at least one desired group')).toBeTruthy();
    expect(createSwapRequest).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Group 3 (CS, semester 5)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    const dialog = await screen.findByRole('dialog', { name: 'Submit this swap request?' });
    expect(within(dialog).getByText(/from group 1 into group 3/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit request' }));

    await waitFor(() =>
      expect(createSwapRequest).toHaveBeenCalledWith({ term: 't1', desiredGroups: [3] }),
    );
    expect(await screen.findByText('Swap request submitted')).toBeTruthy();
  });

  it('shows the open request instead of the form', async () => {
    getCurrentSwapRequest.mockResolvedValue({
      ...openWindow,
      request: {
        _id: 'r1',
        status: 'open',
        fromGroup: 1,
        desiredGroups: [2, 3],
        createdAt: '2026-11-01T10:00:00.000Z',
        swapDeadline: '2099-01-01T10:00:00.000Z',
        term: { _id: 't1', academicYear: '2026/2027', season: 'Winter' },
      },
    });
    renderPage();
    expect(await screen.findByText('You already have an open swap request')).toBeTruthy();
    expect(screen.getByText('2, 3')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit request' })).toBeNull();
  });

  it('blocks the form when the one active request is in another term', async () => {
    getCurrentSwapRequest.mockResolvedValue({
      ...openWindow,
      request: {
        _id: 'r2',
        status: 'open',
        fromGroup: 2,
        desiredGroups: [1],
        term: { _id: 't0', academicYear: '2025/2026', season: 'Spring' },
      },
    });
    renderPage();
    expect(await screen.findByText(/Your open request is for 2025\/2026 Spring/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit request' })).toBeNull();
  });

  it('shows the current group read-only, with no way to edit it', async () => {
    renderPage();
    expect(
      await screen.findByText('Read from your processed schedule. You cannot change it here.'),
    ).toBeTruthy();
    // The only inputs are the term picker and the desired-group checkboxes.
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  });

  it('explains that the deadline has passed and hides the form', async () => {
    getCurrentSwapRequest.mockResolvedValue({ ...openWindow, deadlinePassed: true });
    renderPage();
    expect(await screen.findByText('The swap deadline has passed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit request' })).toBeNull();
  });

  it('says when no group can be swapped with', async () => {
    getSwapDestinations.mockResolvedValue({ term: TERM, currentGroup: group(1), destinations: [] });
    renderPage();
    expect(await screen.findByText('No group to swap with')).toBeTruthy();
  });

  it('shows the server field error under the groups and keeps the form', async () => {
    createSwapRequest.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        data: {
          success: false,
          message: 'Choose only eligible destination groups',
          details: [
            {
              path: 'desiredGroups',
              message: 'Group 2 is not an eligible destination for your schedule',
            },
          ],
        },
      }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Group 2 (CS, semester 5)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit request' }));

    expect(
      await screen.findByText('Group 2 is not an eligible destination for your schedule'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit request' })).toBeTruthy();
  });

  it('offers a retry when the terms cannot be loaded', async () => {
    getSwapTerms.mockRejectedValueOnce(new Error('offline'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Your current group')).toBeTruthy();
    expect(getSwapTerms).toHaveBeenCalledTimes(2);
  });

  it('says what to do when the student has no schedule yet', async () => {
    getSwapTerms.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No schedule to swap yet')).toBeTruthy();
  });

  it('shows no term picker for a student with one term, only the term name', async () => {
    renderPage();
    expect(await screen.findByText('Your current group')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Term' })).toBeNull();
    expect(screen.getByText('2026/2027 Winter')).toBeTruthy();
  });

  it('offers a term picker when the student has schedules in several terms', async () => {
    getSwapTerms.mockResolvedValue([
      TERM,
      { _id: 't0', academicYear: '2025/2026', season: 'Spring', groupNumber: 2 },
    ]);
    renderPage();
    expect(await screen.findByRole('combobox', { name: 'Term' })).toBeTruthy();
  });
});

describe('NewSwapRequestPage: withdraw the open request (REQ-039)', () => {
  const OPEN = {
    _id: 'r1',
    status: 'open',
    fromGroup: 1,
    desiredGroups: [2, 3],
    createdAt: '2026-11-01T10:00:00.000Z',
    swapDeadline: '2099-01-01T10:00:00.000Z',
    term: { _id: 't1', academicYear: '2026/2027', season: 'Winter' },
  };

  // Shows the open request, presses Withdraw request and returns the confirmation dialog.
  async function openConfirm() {
    getCurrentSwapRequest.mockResolvedValue({ ...openWindow, request: OPEN });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw request' }));
    return screen.findByRole('dialog', { name: 'Withdraw this swap request?' });
  }

  it('asks first, then withdraws and shows the form again', async () => {
    withdrawSwapRequest.mockResolvedValue({ _id: 'r1', status: 'withdrawn' });
    const dialog = await openConfirm();
    expect(within(dialog).getByText(/from group 1 into group 2, 3 is closed/)).toBeTruthy();
    expect(withdrawSwapRequest).not.toHaveBeenCalled();

    // After withdrawing, the term has no open request any more.
    getCurrentSwapRequest.mockResolvedValue(openWindow);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => expect(withdrawSwapRequest).toHaveBeenCalledWith('r1'));
    expect(await screen.findByText('Swap request withdrawn')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Submit request' })).toBeTruthy();
  });

  it('does nothing when the student cancels', async () => {
    const dialog = await openConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(withdrawSwapRequest).not.toHaveBeenCalled();
    expect(screen.getByText('You already have an open swap request')).toBeTruthy();
  });

  it('shows the server reason when the request was completed meanwhile', async () => {
    withdrawSwapRequest.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 409,
        data: { success: false, message: 'This swap request is completed and cannot be withdrawn' },
      }),
    );
    const dialog = await openConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw request' }));
    expect(
      await screen.findByText('This swap request is completed and cannot be withdrawn'),
    ).toBeTruthy();
  });
});
