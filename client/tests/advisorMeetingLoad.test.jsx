import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdvisorMeetingLoadPage from '../src/pages/advisorMeetingLoad/AdvisorMeetingLoadPage';
import { getAdvisorMeetingLoad } from '../src/api/advisorMeetingLoad';
import { NotifyProvider } from '../src/ui';

// The Coordinator's "Advising meetings" page: meeting load per advisor.
vi.mock('../src/api/advisorMeetingLoad', () => ({ getAdvisorMeetingLoad: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const row = {
  id: 'a1',
  name: 'Hana Adel',
  email: 'hana.adel@guc.edu.eg',
  upcoming: 1,
  attended: 2,
  noShow: 3,
  cancelled: 4,
  total: 10,
};
const listOf = (items) => ({
  items,
  meta: { page: 1, limit: 20, total: items.length, pages: 1 },
});

const renderPage = (url = '/meeting-load') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <AdvisorMeetingLoadPage />
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Advising meetings (coordinator)', () => {
  it('shows the counts of each advisor', async () => {
    getAdvisorMeetingLoad.mockResolvedValue(listOf([row]));
    renderPage();
    expect(await screen.findByText('Hana Adel')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Advising meetings' })).toBeTruthy();
    expect(screen.getByText('hana.adel@guc.edu.eg')).toBeTruthy();
    for (const count of ['1', '2', '3', '4', '10']) {
      expect(screen.getByText(count)).toBeTruthy();
    }
  });

  it('loads again when a date changes', async () => {
    getAdvisorMeetingLoad.mockResolvedValue(listOf([row]));
    renderPage();
    await screen.findByText('Hana Adel');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    await waitFor(() =>
      expect(getAdvisorMeetingLoad).toHaveBeenLastCalledWith({
        from: '2026-12-01',
        to: undefined,
        page: 1,
      }),
    );
  });

  it('explains an invalid range and does not ask the server', async () => {
    renderPage('/meeting-load?from=2026-12-14&to=2026-12-13');
    expect(await screen.findByText('Check the dates')).toBeTruthy();
    expect(screen.getByText('Pick a date on or after the From date.')).toBeTruthy();
    expect(getAdvisorMeetingLoad).not.toHaveBeenCalled();
  });

  it('shows an empty state', async () => {
    getAdvisorMeetingLoad.mockResolvedValue(listOf([]));
    renderPage();
    expect(await screen.findByText('No advisors')).toBeTruthy();
  });

  it('shows an error with retry', async () => {
    getAdvisorMeetingLoad.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    getAdvisorMeetingLoad.mockResolvedValueOnce(listOf([row]));
    renderPage();
    expect(await screen.findByText('Server down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Hana Adel')).toBeTruthy();
  });
});
