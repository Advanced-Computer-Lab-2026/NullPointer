import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OfficeHoursPage from '../src/pages/advisorMeetings/OfficeHoursPage';
import MyAdvisorMeetingsPage from '../src/pages/advisorMeetings/MyAdvisorMeetingsPage';
import { NotifyProvider } from '../src/ui';
import {
  bookMeeting,
  cancelMeeting,
  getMyAvailability,
  getMySlots,
  listMyMeetings,
  rescheduleMeeting,
  saveMyAvailability,
} from '../src/api/advisorMeetings';

// Advisor office hours and booking: the advisor's availability page and the student's booking page.
vi.mock('../src/api/advisorMeetings', () => ({
  getMyAvailability: vi.fn(),
  saveMyAvailability: vi.fn(),
  getMySlots: vi.fn(),
  listMyMeetings: vi.fn(),
  bookMeeting: vi.fn(),
  cancelMeeting: vi.fn(),
  rescheduleMeeting: vi.fn(),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const renderPage = (page) =>
  render(
    <NotifyProvider>
      <MemoryRouter>{page}</MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Office hours (advisor)', () => {
  const sunday = { day: 'Sunday', startTime: '10:00', endTime: '11:00' };

  it('lists one row for each 15-minute slot of a window', async () => {
    getMyAvailability.mockResolvedValue({ windows: [sunday], slotMinutes: 15, updatedAt: null });
    renderPage(<OfficeHoursPage />);
    expect(await screen.findAllByText('Sunday')).toHaveLength(4);
    expect(screen.getByRole('heading', { name: 'Office hours' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Sunday 10:45-11:00' })).toBeTruthy();
  });

  it('shows an empty state when there are no windows', async () => {
    getMyAvailability.mockResolvedValue({ windows: [], slotMinutes: 15, updatedAt: null });
    renderPage(<OfficeHoursPage />);
    expect(await screen.findByText('No office hours yet')).toBeTruthy();
  });

  it('adds a window by saving the whole list', async () => {
    getMyAvailability.mockResolvedValue({ windows: [sunday], slotMinutes: 15, updatedAt: null });
    saveMyAvailability.mockResolvedValue({});
    renderPage(<OfficeHoursPage />);
    await screen.findAllByText('Sunday');
    fireEvent.click(screen.getByRole('button', { name: 'Add time' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/^To/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '12:45' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add time' }));
    await waitFor(() =>
      expect(saveMyAvailability).toHaveBeenCalledWith([
        sunday,
        { day: 'Sunday', startTime: '12:45', endTime: '13:00' },
      ]),
    );
    expect(await screen.findByText(/Added Sunday 12:45-13:00/)).toBeTruthy();
  });

  it('adds several slots at once, each starting after the one above', async () => {
    getMyAvailability.mockResolvedValue({ windows: [], slotMinutes: 15, updatedAt: null });
    saveMyAvailability.mockResolvedValue({});
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Add time' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add another slot' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add another slot' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove slot 3' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add time' }));
    await waitFor(() =>
      expect(saveMyAvailability).toHaveBeenCalledWith([
        { day: 'Sunday', startTime: '10:00', endTime: '10:15' },
        { day: 'Sunday', startTime: '10:15', endTime: '10:30' },
      ]),
    );
    expect(await screen.findByText(/Added 2 slots on Sunday/)).toBeTruthy();
  });

  it('does not save two new slots at the same time', async () => {
    getMyAvailability.mockResolvedValue({ windows: [], slotMinutes: 15, updatedAt: null });
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Add time' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add another slot' }));
    fireEvent.change(within(dialog).getByLabelText(/Start time 2/), { target: { value: '10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add time' }));
    expect(await within(dialog).findByText('This overlaps Sunday 10:00-10:15.')).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('refuses a start that would end after midnight', async () => {
    getMyAvailability.mockResolvedValue({ windows: [sunday], slotMinutes: 15, updatedAt: null });
    renderPage(<OfficeHoursPage />);
    await screen.findAllByText('Sunday');
    fireEvent.click(screen.getByRole('button', { name: 'Add time' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '23:45' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add time' }));
    expect(await within(dialog).findByText('The latest start time is 23:30.')).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('does not save an overlapping window and says why', async () => {
    getMyAvailability.mockResolvedValue({ windows: [sunday], slotMinutes: 15, updatedAt: null });
    renderPage(<OfficeHoursPage />);
    await screen.findAllByText('Sunday');
    fireEvent.click(screen.getByRole('button', { name: 'Add time' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '10:30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add time' }));
    expect(await within(dialog).findByText('This overlaps Sunday 10:00-11:00.')).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('refuses times that are not on a quarter hour', async () => {
    getMyAvailability.mockResolvedValue({ windows: [], slotMinutes: 15, updatedAt: null });
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Add time' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '10:10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add time' }));
    expect(await within(dialog).findByText(/Use quarter hours/)).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('removes only the chosen slot after confirming, keeping the rest of its window', async () => {
    getMyAvailability.mockResolvedValue({ windows: [sunday], slotMinutes: 15, updatedAt: null });
    saveMyAvailability.mockResolvedValue({});
    renderPage(<OfficeHoursPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Sunday 10:15-10:30' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Meetings already booked in it stay booked/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove time' }));
    await waitFor(() =>
      expect(saveMyAvailability).toHaveBeenCalledWith([
        { day: 'Sunday', startTime: '10:00', endTime: '10:15' },
        { day: 'Sunday', startTime: '10:30', endTime: '11:00' },
      ]),
    );
  });
});

describe('Advisor meetings (advising student)', () => {
  const slot = (startAt, time) => ({ startAt, endAt: startAt, time });
  const slots = (overrides = {}) => ({
    advisor: { name: 'Hana Adel', email: 'hana@guc.edu.eg' },
    upcoming: null,
    canBook: true,
    blockedReason: null,
    slotMinutes: 15,
    bookingWindowDays: 14,
    changeCutoffHours: 2,
    days: [
      {
        date: '2026-12-07',
        day: 'Monday',
        slots: [
          slot('2026-12-07T07:00:00.000Z', '09:00'),
          slot('2026-12-07T07:15:00.000Z', '09:15'),
        ],
      },
    ],
    ...overrides,
  });
  const upcoming = (overrides = {}) => ({
    id: 'm1',
    startAt: '2026-12-07T07:00:00.000Z',
    endAt: '2026-12-07T07:15:00.000Z',
    status: 'booked',
    advisor: { name: 'Hana Adel' },
    changeDeadline: '2026-12-07T05:00:00.000Z',
    canCancel: true,
    canReschedule: true,
    ...overrides,
  });
  const noHistory = { items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } };

  it('shows the free times by day and books one after confirming', async () => {
    getMySlots.mockResolvedValue(slots());
    listMyMeetings.mockResolvedValue(noHistory);
    bookMeeting.mockResolvedValue(upcoming());
    renderPage(<MyAdvisorMeetingsPage />);

    expect(await screen.findByText(/with your advisor, Hana Adel/)).toBeTruthy();
    expect(screen.getByText('Monday 7 Dec')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Monday 7 Dec 09:15' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Book Monday 7 Dec at 09:15?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Book meeting' }));
    await waitFor(() => expect(bookMeeting).toHaveBeenCalledWith('2026-12-07T07:15:00.000Z'));
    expect(await screen.findByText(/Booked Monday 7 Dec at 09:15 with Hana Adel/)).toBeTruthy();
    expect(getMySlots).toHaveBeenCalledTimes(2);
  });

  it('says the time was taken when booking fails', async () => {
    getMySlots.mockResolvedValue(slots());
    listMyMeetings.mockResolvedValue(noHistory);
    bookMeeting.mockRejectedValue({
      response: { data: { message: 'This time was just booked. Pick another time.' } },
    });
    renderPage(<MyAdvisorMeetingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Monday 7 Dec 09:00' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Book meeting' }),
    );
    expect(
      await screen.findByText(/Could not book this time. This time was just booked/),
    ).toBeTruthy();
  });

  it('shows the upcoming meeting instead of the free times, and cancels it after confirming', async () => {
    getMySlots.mockResolvedValue(
      slots({ upcoming: upcoming(), canBook: false, blockedReason: 'has_upcoming' }),
    );
    listMyMeetings.mockResolvedValue({
      items: [upcoming()],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    cancelMeeting.mockResolvedValue({});
    renderPage(<MyAdvisorMeetingsPage />);

    expect(await screen.findByText('Your next meeting')).toBeTruthy();
    expect(screen.queryByText('Book a meeting')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel meeting' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/the time is freed for other students/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel meeting' }));
    await waitFor(() => expect(cancelMeeting).toHaveBeenCalledWith('m1'));
    expect(await screen.findByText(/Meeting cancelled/)).toBeTruthy();
  });

  it('reschedules to a new time picked in the dialog', async () => {
    getMySlots.mockResolvedValue(
      slots({ upcoming: upcoming(), canBook: false, blockedReason: 'has_upcoming' }),
    );
    listMyMeetings.mockResolvedValue(noHistory);
    rescheduleMeeting.mockResolvedValue({});
    renderPage(<MyAdvisorMeetingsPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reschedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move meeting' }));
    expect(await within(dialog).findByText('Pick a new time.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Monday 7 Dec 09:15' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move meeting' }));
    await waitFor(() =>
      expect(rescheduleMeeting).toHaveBeenCalledWith('m1', '2026-12-07T07:15:00.000Z'),
    );
  });

  it('disables changes less than 2 hours before and says why', async () => {
    const soon = upcoming({ canCancel: false, canReschedule: false });
    getMySlots.mockResolvedValue(
      slots({ upcoming: soon, canBook: false, blockedReason: 'has_upcoming' }),
    );
    listMyMeetings.mockResolvedValue(noHistory);
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText(/can no longer be cancelled or rescheduled/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel meeting' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Reschedule' }).disabled).toBe(true);
  });

  it('explains when there is no advisor', async () => {
    getMySlots.mockResolvedValue(
      slots({ advisor: null, canBook: false, blockedReason: 'no_advisor', days: [] }),
    );
    listMyMeetings.mockResolvedValue(noHistory);
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText('You do not have an advisor yet')).toBeTruthy();
  });

  it('explains when the advisor has no free times', async () => {
    getMySlots.mockResolvedValue(slots({ days: [] }));
    listMyMeetings.mockResolvedValue(noHistory);
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText('No free times in the next 14 days')).toBeTruthy();
  });

  it('shows an error with retry when the times cannot load', async () => {
    getMySlots.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    getMySlots.mockResolvedValueOnce(slots());
    listMyMeetings.mockResolvedValue(noHistory);
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText('Server down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Monday 7 Dec')).toBeTruthy();
  });

  it('lists past meetings with their status', async () => {
    getMySlots.mockResolvedValue(slots());
    listMyMeetings.mockResolvedValue({
      items: [upcoming({ id: 'm2', status: 'cancelled', canCancel: false })],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText('Cancelled')).toBeTruthy();
  });
});
