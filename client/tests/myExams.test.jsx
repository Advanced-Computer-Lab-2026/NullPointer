import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MyExamsPage from '../src/pages/examSchedule/MyExamsPage';
import { getMyExams } from '../src/api/examSchedules';
import { NotifyProvider } from '../src/ui';

// Sprint 3: a student's own final exams.
vi.mock('../src/api/examSchedules', () => ({ getMyExams: vi.fn() }));
vi.mock('../src/components/calendar/CalendarSyncDialog', () => ({
  default: () => <div role="dialog" aria-label="Google Calendar" />,
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error?.response?.data?.message || 'Network error',
}));

const term = { id: 't1', academicYear: '2026/2027', season: 'Winter' };
const renderPage = () =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={['/my-exams']}>
        <MyExamsPage />
      </MemoryRouter>
    </NotifyProvider>,
  );

describe('MyExamsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 10, 8, 0));
  });
  afterEach(() => vi.useRealTimers());

  it('says when the timetable is not published yet', async () => {
    getMyExams.mockResolvedValue({ published: false, term, exams: [] });
    renderPage();
    expect(await screen.findByText("Your exam timetable isn't published yet")).toBeTruthy();
    expect(screen.getByText("You'll get a notification when it is.")).toBeTruthy();
    expect(screen.getByText('Your final exams for 2026/2027 Winter.')).toBeTruthy();
  });

  it('lists the published exams in date order with how far away they are', async () => {
    getMyExams.mockResolvedValue({
      published: true,
      term,
      exams: [
        { courseCode: 'CSEN503', courseName: 'Networks', date: '2027-01-14T00:00:00.000Z', startTime: '12:00', endTime: '14:00' },
        { courseCode: 'CSEN501', courseName: 'Databases I', date: '2027-01-10T00:00:00.000Z', startTime: '09:00', endTime: '11:00' },
        { courseCode: 'DMET502', courseName: 'Computer graphics', date: '2027-01-11T00:00:00.000Z', startTime: '09:00', endTime: '11:00' },
      ],
    });
    renderPage();
    expect(await screen.findByText('CSEN501')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'My exams' })).toBeTruthy();
    expect(screen.getByText('Your final exams for 2026/2027 Winter.')).toBeTruthy();
    expect(screen.getByText('10 Jan 2027')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(screen.getByText('In 4 days')).toBeTruthy();
    expect(screen.getByText('12:00–14:00')).toBeTruthy();
    const rows = screen.getAllByRole('row').map((r) => r.textContent);
    const order = ['CSEN501', 'DMET502', 'CSEN503'].map((code) => rows.findIndex((t) => t.includes(code)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(screen.queryByRole('button', { name: /Export/ })).toBeNull();
  });

  it('shows an error with a retry', async () => {
    getMyExams
      .mockRejectedValueOnce({ response: { data: { message: 'Server is down' } } })
      .mockResolvedValueOnce({ published: false, term, exams: [] });
    renderPage();
    expect(await screen.findByText('Server is down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText("Your exam timetable isn't published yet")).toBeTruthy();
  });

  it("says when my schedule is not final yet (not counted), instead of 'no exams'", async () => {
    getMyExams.mockResolvedValueOnce({ published: true, counted: false, term, exams: [] });
    renderPage();
    expect(await screen.findByText("Your schedule isn't final yet")).toBeTruthy();
    expect(screen.queryByText('You have no exams this term')).toBeNull();
  });

  it('says when a published timetable has none of my courses, and marks past exams as done', async () => {
    getMyExams.mockResolvedValueOnce({ published: true, term, exams: [] });
    const { unmount } = renderPage();
    expect(await screen.findByText('You have no exams this term')).toBeTruthy();
    unmount();
    getMyExams.mockResolvedValueOnce({
      published: true,
      term,
      exams: [{ courseCode: 'CSEN501', courseName: 'Databases I', date: '2027-01-09T00:00:00.000Z', startTime: '09:00', endTime: '11:00' }],
    });
    renderPage();
    expect(await screen.findByText('Done')).toBeTruthy();
    expect(screen.getByText('9 Jan 2027')).toBeTruthy(); // the calendar day, never shifted by the time zone
  });

  it('shows each exam room and opens the Google Calendar sync', async () => {
    getMyExams.mockResolvedValue({
      published: true,
      term,
      exams: [
        { courseCode: 'CSEN501', courseName: 'Databases I', date: '2027-01-10T00:00:00.000Z', startTime: '09:00', endTime: '11:00', rooms: [{ name: 'H12', seats: 40 }, { name: 'H13', seats: 5 }] },
      ],
    });
    renderPage();
    expect(await screen.findByText('H12, H13')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Sync to Google Calendar' });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(screen.getByRole('dialog', { name: 'Google Calendar' })).toBeTruthy();
  });

  it('keeps the calendar sync off until the timetable is published', async () => {
    getMyExams.mockResolvedValue({ published: false, term, exams: [] });
    renderPage();
    await screen.findByText("Your exam timetable isn't published yet");
    expect(screen.getByRole('button', { name: 'Sync to Google Calendar' }).disabled).toBe(true);
  });
});
