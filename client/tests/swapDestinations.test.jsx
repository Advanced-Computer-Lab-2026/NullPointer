import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AxiosError } from 'axios';
import SwapDestinationsPage from '../src/pages/swapDestinations/SwapDestinationsPage';
import { NotifyProvider } from '../src/ui';
import { getSwapDestinations, getSwapTerms } from '../src/api/swapDestinations';

// REQ-034 frontend revamp: the Swap destinations page on the UI kit (header, sections, kit states, term in the
// URL). The matching rule itself is tested on the server.

vi.mock('../src/api/swapDestinations', () => ({
  getSwapTerms: vi.fn(),
  getSwapDestinations: vi.fn(),
}));

// The page loads in two steps (terms, then groups), which can exceed 1 s on a slow machine.
configure({ asyncUtilTimeout: 5000 });

const WINTER = { _id: 't1', academicYear: '2026/2027', season: 'Winter', groupNumber: 1 };
const SPRING = { _id: 't2', academicYear: '2025/2026', season: 'Spring', groupNumber: 3 };
const SESSION = {
  slotId: 'sl1',
  courseCode: 'CSEN 701',
  slotType: 'lecture',
  day: 'Saturday',
  startTime: '08:15',
  endTime: '09:45',
  room: 'H13',
};
const DATA = {
  currentGroup: {
    templateId: 'g1',
    groupNumber: 1,
    major: 'CS',
    semester: 7,
    courseCodes: ['CSEN 701', 'CSEN 702'],
    sessions: [SESSION],
  },
  destinations: [
    {
      templateId: 'g2',
      groupNumber: 2,
      major: 'DMET',
      semester: 7,
      sessions: [{ ...SESSION, slotId: 'sl2', day: 'Sunday' }],
    },
  ],
};

// Renders the page at an address, inside the router and the notification provider.
function renderAt(url = '/swap-destinations') {
  return render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/swap-destinations" element={<SwapDestinationsPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  getSwapTerms.mockResolvedValue([WINTER]);
  getSwapDestinations.mockResolvedValue(DATA);
});

describe('Swap destinations (REQ-034)', () => {
  it('shows the header, my group and the groups I could swap with', async () => {
    renderAt();
    expect(screen.getByRole('heading', { name: 'Swap destinations' })).toBeTruthy();
    expect(await screen.findByText('Groups you could swap with')).toBeTruthy();
    expect(getSwapDestinations).toHaveBeenCalledWith('t1');
    expect(screen.getByText('Your group')).toBeTruthy();
    expect(screen.getByText('CSEN 701, CSEN 702')).toBeTruthy();
    expect(screen.getByText('CS, semester 7')).toBeTruthy();
    // Another major can have the same courses, so each group says its major and semester.
    expect(screen.getByRole('heading', { name: 'Group 2 (DMET, semester 7)' })).toBeTruthy();
    // The layout adds Back; the page no longer has its own "Back to home".
    expect(screen.queryByRole('link', { name: /Back to home/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Request a swap' }).getAttribute('href')).toBe(
      '/swap-requests/new',
    );
  });

  it('says plainly when no other group has exactly my courses', async () => {
    getSwapDestinations.mockResolvedValue({ ...DATA, destinations: [] });
    renderAt();
    expect(await screen.findByText('No matching groups')).toBeTruthy();
  });

  it('shows an empty state when I have no schedule yet', async () => {
    getSwapTerms.mockResolvedValue([]);
    renderAt();
    expect(await screen.findByText('No schedule yet')).toBeTruthy();
    expect(getSwapDestinations).not.toHaveBeenCalled();
  });

  it('retries after the terms fail to load', async () => {
    getSwapTerms.mockRejectedValueOnce(
      new AxiosError('failed', 'ERR', undefined, undefined, {
        status: 500,
        data: { message: 'The server had a problem' },
      }),
    );
    renderAt();
    expect(await screen.findByText('Could not load your terms')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Groups you could swap with')).toBeTruthy();
  });

  it('retries after the groups fail to load', async () => {
    getSwapDestinations.mockRejectedValueOnce(
      new AxiosError('failed', 'ERR', undefined, undefined, {
        status: 500,
        data: { message: 'The server had a problem' },
      }),
    );
    renderAt();
    expect(await screen.findByText('Could not load the groups')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Groups you could swap with')).toBeTruthy();
  });

  it('reads the term from the URL and offers a picker only with several terms', async () => {
    getSwapTerms.mockResolvedValue([WINTER, SPRING]);
    renderAt('/swap-destinations?term=t2');
    await screen.findByText('Groups you could swap with');
    expect(getSwapDestinations).toHaveBeenCalledWith('t2');
    const picker = screen.getByRole('combobox', { name: 'Term' });
    expect(picker.textContent).toContain('2025/2026 Spring');

    fireEvent.mouseDown(picker);
    const listbox = await screen.findByRole('listbox');
    fireEvent.click(within(listbox).getByRole('option', { name: /2026\/2027 Winter/ }));
    await waitFor(() => expect(getSwapDestinations).toHaveBeenLastCalledWith('t1'));
  });
});
