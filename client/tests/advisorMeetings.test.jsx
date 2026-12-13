import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  // Sunday 13 Dec 2026, 09:00 local time.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 9, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const sunday = { date: '2026-12-13', day: 'Sunday', startTime: '10:00', endTime: '11:00' };
  const saved = { date: '2026-12-13', startTime: '10:00', endTime: '11:00' };
  const availability = (windows) =>
    getMyAvailability.mockResolvedValue({ windows, slotMinutes: 15, updatedAt: null });
  const openDialog = async () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Add time' })[0]);
    return screen.findByRole('dialog');
  };
  const submit = (dialog) =>
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add time' }));

  it('lists one row for each 15-minute slot of a window, with its date', async () => {
    availability([sunday]);
    renderPage(<OfficeHoursPage />);
    expect(await screen.findAllByText('Sunday')).toHaveLength(4);
    expect(screen.getAllByText('13 Dec 2026')).toHaveLength(4);
    expect(screen.getByRole('heading', { name: 'Office hours' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Sunday 13 Dec 10:45-11:00' })).toBeTruthy();
  });

  it('leaves out the slots that have already started', async () => {
    vi.setSystemTime(new Date(2026, 11, 13, 10, 20));
    availability([sunday]);
    renderPage(<OfficeHoursPage />);
    expect(await screen.findAllByText('Sunday')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /10:15-10:30/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Sunday 13 Dec 10:30-10:45' })).toBeTruthy();
  });

  it('shows an empty state when there are no windows', async () => {
    availability([]);
    renderPage(<OfficeHoursPage />);
    expect(await screen.findByText('No office hours yet')).toBeTruthy();
  });

  it('adds a time on the picked day of this week by saving the whole list', async () => {
    availability([sunday]);
    saveMyAvailability.mockResolvedValue({});
    renderPage(<OfficeHoursPage />);
    await screen.findAllByText('Sunday');
    const dialog = await openDialog();
    const day = within(dialog).getByRole('combobox', { name: /Day/ });
    expect(day.textContent).toBe('Sunday');
    fireEvent.mouseDown(day);
    fireEvent.click(await screen.findByRole('option', { name: 'Saturday' }));
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '12:45' } });
    submit(dialog);
    await waitFor(() =>
      expect(saveMyAvailability).toHaveBeenCalledWith([
        saved,
        { date: '2026-12-19', startTime: '12:45', endTime: '13:00' },
      ]),
    );
    expect(await screen.findByText(/Added Saturday 19 Dec 12:45-13:00/)).toBeTruthy();
  });

  it('adds several slots at once, each starting after the one above', async () => {
    availability([]);
    saveMyAvailability.mockResolvedValue({});
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add another slot' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add another slot' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove slot 3' }));
    submit(dialog);
    await waitFor(() =>
      expect(saveMyAvailability).toHaveBeenCalledWith([
        { date: '2026-12-13', startTime: '10:00', endTime: '10:15' },
        { date: '2026-12-13', startTime: '10:15', endTime: '10:30' },
      ]),
    );
    expect(await screen.findByText(/Added 2 slots on Sunday 13 Dec/)).toBeTruthy();
  });

  it("offers only this week's days, from today to the day before the same weekday", async () => {
    availability([]);
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    const dialog = await openDialog();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: /Day/ }));
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Saturday',
    ]);
  });

  it('refuses a time today that has already started', async () => {
    availability([]);
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '08:45' } });
    submit(dialog);
    expect(
      await within(dialog).findByText('This time has already started. Pick a later time.'),
    ).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('does not save two new slots at the same time', async () => {
    availability([]);
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add another slot' }));
    fireEvent.change(within(dialog).getByLabelText(/Start time 2/), { target: { value: '10:00' } });
    submit(dialog);
    expect(
      await within(dialog).findByText('This overlaps Sunday 13 Dec 10:00-10:15.'),
    ).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('refuses a start that would end after midnight', async () => {
    availability([sunday]);
    renderPage(<OfficeHoursPage />);
    await screen.findAllByText('Sunday');
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '23:45' } });
    submit(dialog);
    expect(await within(dialog).findByText('The latest start time is 23:30.')).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('does not save an overlapping time on the same date and says why', async () => {
    availability([sunday]);
    renderPage(<OfficeHoursPage />);
    await screen.findAllByText('Sunday');
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '10:30' } });
    submit(dialog);
    expect(
      await within(dialog).findByText('This overlaps Sunday 13 Dec 10:00-11:00.'),
    ).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('refuses times that are not on a quarter hour', async () => {
    availability([]);
    renderPage(<OfficeHoursPage />);
    await screen.findByText('No office hours yet');
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/Start time/), { target: { value: '10:10' } });
    submit(dialog);
    expect(await within(dialog).findByText(/Use quarter hours/)).toBeTruthy();
    expect(saveMyAvailability).not.toHaveBeenCalled();
  });

  it('removes only the chosen slot after confirming, keeping the rest of its window', async () => {
    availability([sunday]);
    saveMyAvailability.mockResolvedValue({});
    renderPage(<OfficeHoursPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove Sunday 13 Dec 10:15-10:30' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Meetings already booked in it stay booked/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove time' }));
    await waitFor(() =>
      expect(saveMyAvailability).toHaveBeenCalledWith([
        { date: '2026-12-13', startTime: '10:00', endTime: '10:15' },
        { date: '2026-12-13', startTime: '10:30', endTime: '11:00' },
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

  const withUpcoming = (meeting = upcoming()) =>
    slots({ upcoming: meeting, canBook: false, blockedReason: 'has_upcoming' });
  const listOf = (...items) => ({
    items,
    meta: { page: 1, limit: 20, total: items.length, pages: 1 },
  });

  it('shows every meeting in one table, with the actions only on the upcoming row', async () => {
    getMySlots.mockResolvedValue(withUpcoming());
    listMyMeetings.mockResolvedValue(
      listOf(
        upcoming(),
        upcoming({ id: 'm0', status: 'cancelled', changeDeadline: null, canCancel: false }),
      ),
    );
    renderPage(<MyAdvisorMeetingsPage />);

    const table = await screen.findByRole('table');
    await within(table).findByText('Booked');
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent);
    expect(headers).toEqual(['Date', 'Change until', 'Status', 'Actions']);
    expect(screen.queryByText('Your next meeting')).toBeNull();
    expect(screen.queryByText('Book a meeting')).toBeNull();

    const [, upcomingRow, cancelledRow] = within(table).getAllByRole('row');
    expect(within(upcomingRow).getByText('Booked')).toBeTruthy();
    expect(within(upcomingRow).getByRole('button', { name: 'Reschedule' })).toBeTruthy();
    expect(within(upcomingRow).getByRole('button', { name: 'Cancel meeting' })).toBeTruthy();
    expect(within(cancelledRow).getByText('Cancelled')).toBeTruthy();
    expect(within(cancelledRow).getByText('-')).toBeTruthy();
    expect(within(cancelledRow).queryByRole('button')).toBeNull();
  });

  it('cancels the upcoming meeting from its row after confirming', async () => {
    getMySlots.mockResolvedValue(withUpcoming());
    listMyMeetings.mockResolvedValue(listOf(upcoming()));
    cancelMeeting.mockResolvedValue({});
    renderPage(<MyAdvisorMeetingsPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel meeting' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        /Your meeting will be cancelled\. You can book a new time afterwards\./,
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel meeting' }));
    await waitFor(() => expect(cancelMeeting).toHaveBeenCalledWith('m1'));
    expect(await screen.findByText(/Meeting cancelled/)).toBeTruthy();
  });

  it('reschedules to a new time picked in the dialog', async () => {
    getMySlots.mockResolvedValue(withUpcoming());
    listMyMeetings.mockResolvedValue(listOf(upcoming()));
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
    getMySlots.mockResolvedValue(withUpcoming(soon));
    listMyMeetings.mockResolvedValue(listOf(soon));
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText(/can no longer be cancelled or rescheduled/)).toBeTruthy();
    expect((await screen.findByRole('button', { name: 'Cancel meeting' })).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Reschedule' }).disabled).toBe(true);
  });

  it('still says why when the upcoming meeting is not on the open page', async () => {
    const soon = upcoming({ canCancel: false, canReschedule: false });
    getMySlots.mockResolvedValue(withUpcoming(soon));
    listMyMeetings.mockResolvedValue({
      items: [upcoming({ id: 'm9', status: 'attended', changeDeadline: null, canCancel: false })],
      meta: { page: 2, limit: 20, total: 21, pages: 2 },
    });
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText(/can no longer be cancelled or rescheduled/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel meeting' })).toBeNull();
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

  it('lists past meetings with their status and no actions', async () => {
    getMySlots.mockResolvedValue(slots());
    listMyMeetings.mockResolvedValue(
      listOf(upcoming({ id: 'm2', status: 'cancelled', changeDeadline: null, canCancel: false })),
    );
    renderPage(<MyAdvisorMeetingsPage />);
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel meeting' })).toBeNull();
  });
});
