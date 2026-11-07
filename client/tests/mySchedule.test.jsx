import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import MySchedulePage from '../src/pages/schedule/MySchedulePage';
import { NotifyProvider } from '../src/ui';
import { getMyCourses, getMySchedule } from '../src/api/schedules';

// REQ-031/032/033/049: My schedule, built from the UI kit (loading, empty, error with retry, loaded page).

vi.mock('../src/api/schedules', () => ({
  getMySchedule: vi.fn(),
  getMyCourses: vi.fn(),
  getMyCourse: vi.fn(),
  getMySchedulePdf: vi.fn(),
}));

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const lecture = {
  offeringId: 'off1',
  courseCode: 'CSEN 102',
  courseName: 'Introduction to Computer Science',
  creditHours: 4,
  instructors: ['Dr. Example'],
  slotId: 'slot1',
  type: 'lecture',
  groupNumber: 1,
  day: 'Saturday',
  startTime: '08:30',
  endTime: '10:00',
  room: 'H13',
  week: null,
  hasClash: false,
};
const SCHEDULE = {
  scheduleId: 's1',
  student: { fullName: 'Sara Ali', studentId: '64-10001', major: 'CS', currentSemester: 3 },
  term: { id: 't1', season: 'Winter', academicYear: '2026/2027' },
  groupNumber: 1,
  status: 'processed',
  isFinal: true,
  updatedAt: '2026-09-01T10:00:00.000Z',
  weekDays: DAYS,
  days: DAYS.map((day) => ({
    day,
    isDayOff: day !== 'Saturday',
    sessions: day === 'Saturday' ? [lecture] : [],
  })),
  daysOff: DAYS.slice(1),
  summary: { totalCourses: 1, totalSessions: 1, earliestStart: '08:30', latestEnd: '10:00', hasClashes: false },
};
const COURSES = {
  courses: [
    {
      offeringId: 'off1',
      code: 'CSEN 102',
      name: 'Introduction to Computer Science',
      creditHours: 4,
      courseType: 'core',
      components: ['lecture'],
    },
  ],
  courseCount: 1,
  totalCreditHours: 4,
};

const httpError = (status, message) =>
  new AxiosError(message, String(status), undefined, undefined, {
    status,
    data: { success: false, message },
    statusText: '',
    headers: {},
    config: {},
  });

const renderPage = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <MySchedulePage />
      </NotifyProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.resetAllMocks();
  getMySchedule.mockResolvedValue(SCHEDULE);
  getMyCourses.mockResolvedValue(COURSES);
});

describe('MySchedulePage (UI kit)', () => {
  it('shows a loading skeleton first', () => {
    getMySchedule.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });

  it('shows the header, the week and the registered courses in cards', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'My schedule' })).toBeTruthy();
    expect(screen.getByText('This week')).toBeTruthy();
    expect(screen.getByText('Registered courses')).toBeTruthy();
    expect(screen.getAllByText(/CSEN 102/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Print/ })).toBeTruthy();
  });

  it('shows an empty state when no schedule is shared yet (404)', async () => {
    getMySchedule.mockRejectedValue(httpError(404, 'Your schedule is not available yet'));
    renderPage();
    expect(await screen.findByText('Your schedule is not available yet')).toBeTruthy();
    expect(screen.getByText(/appears here as soon as it is shared with you/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
  });

  it('shows an error with retry for other failures, and loads again on retry', async () => {
    getMySchedule.mockRejectedValueOnce(httpError(500, 'Something broke on the server'));
    renderPage();
    expect(await screen.findByText('Could not load your schedule')).toBeTruthy();
    expect(screen.getByText('Something broke on the server')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(screen.getByText('This week')).toBeTruthy());
    expect(getMySchedule).toHaveBeenCalledTimes(2);
  });
});
