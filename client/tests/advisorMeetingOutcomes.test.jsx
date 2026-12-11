import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdvisorMeetingsListPage from '../src/pages/advisorMeetingOutcomes/AdvisorMeetingsListPage';
import { NotifyProvider } from '../src/ui';
import navItems, { groupTabs, sidebarEntries } from '../src/layouts/navItems';
import { ROLES } from '../src/utils/constants';
import {
  listAdvisorMeetings,
  saveMeetingNote,
  setMeetingOutcome,
} from '../src/api/advisorMeetingOutcomes';

// The advisor's meetings list (attended / no-show and note), shown as a tab of Office hours.
vi.mock('../src/api/advisorMeetingOutcomes', async (importOriginal) => ({
  ...(await importOriginal()),
  listAdvisorMeetings: vi.fn(),
  setMeetingOutcome: vi.fn(),
  saveMeetingNote: vi.fn(),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const meeting = (overrides = {}) => ({
  id: 'm1',
  startAt: '2026-12-06T07:00:00.000Z',
  endAt: '2026-12-06T07:15:00.000Z',
  status: 'booked',
  note: '',
  student: { name: 'Ahmed Hassan', studentId: '58-10231' },
  canMarkOutcome: true,
  canEditNote: true,
  ...overrides,
});
const listOf = (items) => ({
  items,
  meta: { page: 1, limit: 20, total: items.length, pages: 1 },
});

const renderPage = (url = '/meetings') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <AdvisorMeetingsListPage />
      </MemoryRouter>
    </NotifyProvider>,
  );

const chipOf = (text) => screen.getByText(text, { selector: '.MuiChip-label' }).parentElement;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Meetings (advisor)', () => {
  it('lists the student, GUC ID and note', async () => {
    listAdvisorMeetings.mockResolvedValue(listOf([meeting({ note: 'Plan next term' })]));
    renderPage();
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(screen.getByText('58-10231')).toBeTruthy();
    expect(screen.getByText('Plan next term')).toBeTruthy();
  });

  it('asks for the filters in the address', async () => {
    listAdvisorMeetings.mockResolvedValue(listOf([]));
    renderPage('/meetings?status=attended&when=past');
    expect(await screen.findByText('No meetings match')).toBeTruthy();
    expect(listAdvisorMeetings).toHaveBeenCalledWith({
      status: 'attended',
      when: 'past',
      page: 1,
    });
  });

  it('marks a meeting and reloads', async () => {
    listAdvisorMeetings.mockResolvedValue(listOf([meeting()]));
    setMeetingOutcome.mockResolvedValue({});
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Attended' }));
    await waitFor(() => expect(setMeetingOutcome).toHaveBeenCalledWith('m1', 'attended'));
    expect(await screen.findByText('Marked as attended.')).toBeTruthy();
    expect(listAdvisorMeetings).toHaveBeenCalledTimes(2);
  });

  it('says why marking failed', async () => {
    listAdvisorMeetings.mockResolvedValue(listOf([meeting()]));
    setMeetingOutcome.mockRejectedValue({ response: { data: { message: 'Not started.' } } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'No-show' }));
    expect(await screen.findByText('Could not mark the meeting. Not started.')).toBeTruthy();
  });

  it('colours attended green and no-show red', async () => {
    listAdvisorMeetings.mockResolvedValue(
      listOf([meeting({ status: 'attended' }), meeting({ id: 'm2', status: 'no_show' })]),
    );
    renderPage();
    await screen.findAllByText('Ahmed Hassan');
    expect(chipOf('Attended').className).toContain('colorSuccess');
    expect(chipOf('No-show').className).toContain('colorError');
  });

  it('disables marking before the meeting starts, and everything on a cancelled one', async () => {
    listAdvisorMeetings.mockResolvedValue(
      listOf([meeting({ status: 'cancelled', canMarkOutcome: false, canEditNote: false })]),
    );
    renderPage();
    expect((await screen.findByRole('button', { name: 'Attended' })).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'No-show' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Edit note' }).disabled).toBe(true);
  });

  it('saves a note with a character counter', async () => {
    listAdvisorMeetings.mockResolvedValue(listOf([meeting()]));
    saveMeetingNote.mockResolvedValue({});
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit note' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Hello' } });
    expect(within(dialog).getByText(/5\/500 characters/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(saveMeetingNote).toHaveBeenCalledWith('m1', 'Hello'));
    expect(await screen.findByText('Note saved.')).toBeTruthy();
  });

  it('shows an error with retry when the list cannot load', async () => {
    listAdvisorMeetings.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    listAdvisorMeetings.mockResolvedValueOnce(listOf([meeting()]));
    renderPage();
    expect(await screen.findByText('Server down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
  });
});

describe('Office hours tabs (advisor)', () => {
  const forAdvisor = navItems.filter((item) => !item.roles || item.roles.includes(ROLES.ADVISOR));

  it('has one Office hours link that holds both pages', () => {
    const entry = sidebarEntries(forAdvisor).find((item) => item.path === '/office-hours');
    expect(entry.label).toBe('Office hours');
    expect(entry.members).toEqual(['/office-hours', '/meetings']);
    expect(sidebarEntries(forAdvisor).some((item) => item.label === 'Meetings')).toBe(false);
  });

  it('shows the tabs Availability and Meetings', () => {
    expect(groupTabs('office-hours', forAdvisor).map((tab) => tab.label)).toEqual([
      'Availability',
      'Meetings',
    ]);
  });
});
