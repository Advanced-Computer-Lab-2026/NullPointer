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

  it('shows the header, the week and the registered courses', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'My schedule' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Weekly schedule' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Registered courses' })).toBeTruthy();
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
    await waitFor(() => expect(screen.getByRole('region', { name: 'Weekly schedule' })).toBeTruthy());
    expect(getMySchedule).toHaveBeenCalledTimes(2);
  });

  // UI revamp: no summary card and no courses table; REQ-032 and REQ-033 live in the timetable and the course strip.
  it('shows the total credit hours in the header and each course with its credit hours (REQ-032)', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'My schedule' });
    expect(screen.getAllByText('4 credit hours').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /CSEN 102 Introduction to Computer Science, 4 credit hours/ })).toBeTruthy();
  });

  it('lists a registered course that has no weekly class in the course strip', async () => {
    getMyCourses.mockResolvedValue({
      ...COURSES,
      courses: [
        ...COURSES.courses,
        { offeringId: 'off9', code: 'CSEN 999', name: 'Bachelor Thesis', creditHours: 12, courseType: 'core', components: [] },
      ],
      totalCreditHours: 16,
    });
    renderPage();
    expect(await screen.findByRole('button', { name: /CSEN 999 Bachelor Thesis, 12 credit hours/ })).toBeTruthy();
    expect(screen.getAllByText('16 credit hours').length).toBeGreaterThan(0);
  });

  it('opens the course details from a class in the timetable (REQ-033)', async () => {
    const { getMyCourse } = await import('../src/api/schedules');
    getMyCourse.mockResolvedValue({ course: { code: 'CSEN 102', name: 'Introduction to Computer Science', creditHours: 4, instructors: [], lectures: [], tutorials: [], labs: [] } });
    renderPage();
    const grid = await screen.findByRole('region', { name: 'Weekly schedule' });
    fireEvent.click(grid.querySelector('button'));
    await waitFor(() => expect(getMyCourse).toHaveBeenCalledWith('off1'));
  });
});
