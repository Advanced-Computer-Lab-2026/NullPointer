import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import NewSwapRequestPage from '../src/pages/swapRequests/NewSwapRequestPage';
import { NotifyProvider } from '../src/ui';
import { getSwapDestinations, getSwapTerms } from '../src/api/swapDestinations';
import { createSwapRequest, getCurrentSwapRequest } from '../src/api/swapRequests';

// REQ-035: the New swap request page. The server rules are tested in server/tests/swap-requests.test.js.

vi.mock('../src/api/swapDestinations', () => ({
  getSwapTerms: vi.fn(),
  getSwapDestinations: vi.fn(),
}));
vi.mock('../src/api/swapRequests', () => ({
  getCurrentSwapRequest: vi.fn(),
  createSwapRequest: vi.fn(),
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

const renderPage = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <NewSwapRequestPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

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
