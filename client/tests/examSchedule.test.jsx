import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ExamSchedulePage from '../src/pages/examSchedule/ExamSchedulePage';
import {
  getExamTerms,
  exportExamConflicts,
  exportExamSchedule,
  generateExamSchedule,
  getExamSchedule,
  listExamConflicts,
  moveExam,
  publishExamSchedule,
  unpublishExamSchedule,
} from '../src/api/examSchedules';
import { saveBlob } from '../src/pages/scheduleActivity/scheduleActivityOptions';
import { NotifyProvider } from '../src/ui';
import useAuth from '../src/hooks/useAuth';

// Sprint 3: the Coordinator's final exam timetable.
vi.mock('../src/api/examSchedules', () => ({
  getExamSchedule: vi.fn(),
  generateExamSchedule: vi.fn(),
  moveExam: vi.fn(),
  publishExamSchedule: vi.fn(),
  unpublishExamSchedule: vi.fn(),
  listExamConflicts: vi.fn(),
  exportExamSchedule: vi.fn(),
  exportExamConflicts: vi.fn(),
  getExamTerms: vi.fn(),
}));
vi.mock('../src/hooks/useAuth', () => ({ default: vi.fn(() => ({ user: { role: 'coordinator' } })) }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error?.response?.data?.message || 'Network error',
}));
vi.mock('../src/pages/scheduleActivity/scheduleActivityOptions', async (importOriginal) => ({
  ...(await importOriginal()),
  saveBlob: vi.fn(),
}));

const term = { id: 't1', academicYear: '2026/2027', season: 'Winter', teachingEnd: '2027-01-07', termEnd: '2027-01-28' };
const defaults = {
  startDate: '2027-01-10T00:00:00.000Z',
  endDate: '2027-01-21T00:00:00.000Z',
  excludedWeekdays: ['Friday'],
  periods: [{ startTime: '09:00', endTime: '11:00' }],
  seatsPerPeriod: null,
};
const exam = (overrides = {}) => ({
  id: 'e1',
  offeringId: 'o1',
  courseCode: 'CSEN501',
  courseName: 'Databases I',
  date: '2027-01-10T00:00:00.000Z',
  period: 0,
  startTime: '09:00',
  endTime: '11:00',
  studentCount: 120,
  locked: false,
  ...overrides,
});
const schedule = (overrides = {}) => ({
  id: 's1',
  status: 'draft',
  settings: {
    startDate: '2027-01-10T00:00:00.000Z',
    endDate: '2027-01-21T00:00:00.000Z',
    excludedWeekdays: ['Friday'],
    excludedDates: [],
    periods: [
      { startTime: '09:00', endTime: '11:00' },
      { startTime: '12:00', endTime: '14:00' },
    ],
    seatsPerPeriod: null,
  },
  exams: [
    exam(),
    exam({ id: 'e2', courseCode: 'CSEN503', courseName: 'Networks', date: '2027-01-11T00:00:00.000Z', locked: true, studentCount: 90 }),
    exam({ id: 'e3', courseCode: 'DMET502', courseName: 'Computer graphics', period: 1, startTime: '12:00', endTime: '14:00', studentCount: 60 }),
  ],
  summary: {
    studentsCounted: 300,
    normalStudents: 250,
    advisingStudents: 50,
    studentsWithoutSchedule: 4,
    draftsSkipped: 3,
    examCount: 3,
    clashes: 2,
    sameDay: 5,
    backToBack: 0,
    seatOverflow: 0,
    score: 10,
    feasible: true,
  },
  version: 1,
  generatedAt: '2026-12-06T10:00:00.000Z',
  generatedBy: { name: 'Coordinator One', email: 'coord@guc.edu.eg' },
  publishedAt: null,
  stale: false,
  ...overrides,
});
const conflictsPage = (items = []) => ({ items, meta: { page: 1, limit: 10, total: items.length, pages: 1 } });

function Probe() {
  const location = useLocation();
  return <div data-testid="search">{location.search}</div>;
}
const renderPage = (url = '/exam-schedule') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/exam-schedule"
            element={
              <>
                <ExamSchedulePage />
                <Probe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );
const dialog = () => screen.findByRole('dialog');
// Opens the exam period and rooms dialog from the header.
const openSettings = async (name = 'Generate timetable') => {
  fireEvent.click(await screen.findByRole('button', { name }));
  return dialog();
};
const conflict = (type) =>
  listExamConflicts.mock.calls.some(([id, params]) => id === 's1' && params.type === type);

describe('ExamSchedulePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getExamTerms.mockResolvedValue([
      { _id: 't1', academicYear: '2026/2027', season: 'Winter' },
      { _id: 't0', academicYear: '2025/2026', season: 'Spring' },
    ]);
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: null });
    listExamConflicts.mockResolvedValue(conflictsPage());
  });

  it('shows the empty state and the defaults before any timetable exists', async () => {
    renderPage();
    expect(await screen.findByText('No exam timetable yet')).toBeTruthy();
    expect(screen.getByText('Set the exam period and rooms, then generate the timetable.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Exam schedule' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(getExamSchedule).toHaveBeenCalledWith({ term: undefined });
    const box = await openSettings();
    expect(within(box).getByLabelText(/Start date/).value).toBe('2027-01-10');
    expect(within(box).getByLabelText(/End date/).value).toBe('2027-01-21');
    expect(within(box).getByRole('combobox', { name: 'Days off' }).textContent).toContain('Friday');
  });

  it('generates with the settings on screen', async () => {
    generateExamSchedule.mockResolvedValue(schedule());
    renderPage();
    await screen.findByText('No exam timetable yet');
    const box = await openSettings();
    fireEvent.change(screen.getByLabelText('Holiday'), { target: { value: '2027-01-14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add day off' }));
    expect(screen.getByText('Thu 14 Jan')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Days off' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Saturday' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.getByRole('combobox', { name: 'Days off' }).textContent).toContain('Friday, Saturday');
    fireEvent.click(screen.getByRole('button', { name: 'Add period' }));
    fireEvent.change(screen.getByLabelText('Seats per period'), { target: { value: '150' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Generate timetable' }));
    await waitFor(() =>
      expect(generateExamSchedule).toHaveBeenCalledWith({
        term: 't1',
        startDate: '2027-01-10',
        endDate: '2027-01-21',
        excludedWeekdays: ['Friday', 'Saturday'],
        excludedDates: ['2027-01-14'],
        periods: [
          { startTime: '09:00', endTime: '11:00' },
          { startTime: '12:00', endTime: '14:00' },
        ],
        seatsPerPeriod: 150,
        rooms: [],
      }),
    );
    expect(await screen.findByText('Timetable generated with 2 clashes')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('CSEN501')).toBeTruthy();
    expect(screen.getByText('Sun 10 Jan – Thu 21 Jan · 2 periods a day')).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy();
  });

  it('checks the fields before sending and shows the server field errors', async () => {
    generateExamSchedule.mockRejectedValue({
      response: { status: 400, data: { message: 'Validation failed', details: [{ path: 'startDate', message: 'Start after the last teaching day.' }] } },
    });
    renderPage();
    await screen.findByText('No exam timetable yet');
    const box = await openSettings();
    fireEvent.change(within(box).getByLabelText(/End date/), { target: { value: '2027-01-01' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Generate timetable' }));
    expect(await screen.findByText('Pick a date on or after the start date.')).toBeTruthy();
    expect(generateExamSchedule).not.toHaveBeenCalled();
    fireEvent.change(within(box).getByLabelText(/End date/), { target: { value: '2027-01-21' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Generate timetable' }));
    expect(await screen.findByText('Start after the last teaching day.')).toBeTruthy();
    expect(screen.getAllByText('Could not generate. Check the highlighted fields.').length).toBeGreaterThan(0);
  });

  it('warns before replacing a draft', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    generateExamSchedule.mockResolvedValue(schedule({ summary: { ...schedule().summary, clashes: 0 }, generatedAt: '2026-12-06T11:00:00.000Z' }));
    renderPage();
    const box = await openSettings('Generate again');
    expect(within(box).getByText('This replaces the current draft. Pinned exams stay where they are.')).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Generate again' }));
    await waitFor(() => expect(generateExamSchedule).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Timetable generated with no clashes')).toBeTruthy();
  });

  it('shows the quality tiles and the infeasible and stale alerts', async () => {
    getExamSchedule.mockResolvedValue({
      term,
      defaults,
      schedule: schedule({ stale: true, summary: { ...schedule().summary, feasible: false } }),
    });
    renderPage();
    expect(await screen.findByText(/300 students checked/)).toBeTruthy();
    expect(screen.getByText('Not enough exam slots for a clash-free timetable')).toBeTruthy();
    expect(
      screen.getByText('Schedules changed since this timetable was generated. Generate again to include the changes.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: /Same day/ }));
    await waitFor(() => expect(screen.getByTestId('search').textContent).toContain('conflicts=sameDay'));
    await waitFor(() => expect(conflict('sameDay')).toBe(true));
  });

  it('counts students (studentsAffected), not pairs of exams, on the tiles', async () => {
    const summary = { ...schedule().summary, sameDay: 48, studentsAffected: { clashes: 2, sameDay: 7, backToBack: 0 } };
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule({ summary }) });
    renderPage();
    expect((await screen.findByRole('link', { name: /Same day/ })).textContent).toContain('7');
    expect(screen.queryByText('48')).toBeNull();
  });

  it('lists the exams by date with the pinned mark', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    renderPage();
    expect(await screen.findByText('CSEN501')).toBeTruthy();
    expect(screen.getByText('Databases I')).toBeTruthy();
    // two exams on 10 Jan share one date cell
    expect(screen.getAllByText('10 Jan 2027')).toHaveLength(1);
    expect(screen.getByText('Sunday')).toBeTruthy();
    expect(screen.getByText('11 Jan 2027')).toBeTruthy();
    expect(screen.getAllByText('09:00–11:00').length).toBe(2);
    expect(screen.getByText('12:00–14:00')).toBeTruthy();
    expect(screen.getAllByLabelText('Pinned')).toHaveLength(1);
    const rows = screen.getAllByRole('row').map((r) => r.textContent);
    const order = ['CSEN501', 'DMET502', 'CSEN503'].map((code) => rows.findIndex((t) => t.includes(code)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(screen.getByRole('button', { name: 'Export CSV' }).disabled).toBe(false);
  });

  it('moves an exam with a PATCH and shows the new timetable', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    moveExam.mockResolvedValue(schedule({ exams: [exam({ date: '2027-01-12T00:00:00.000Z', period: 1, startTime: '12:00', endTime: '14:00', locked: true })] }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Move CSEN501' }));
    const box = await dialog();
    fireEvent.mouseDown(within(box).getByRole('combobox', { name: 'Date' }));
    let listbox = await screen.findByRole('listbox');
    // Friday 15 Jan is a day off, so it is not offered
    expect(within(listbox).queryByText('Fri 15 Jan')).toBeNull();
    fireEvent.click(within(listbox).getByRole('option', { name: 'Tue 12 Jan' }));
    fireEvent.mouseDown(within(box).getByRole('combobox', { name: 'Period' }));
    listbox = await screen.findByRole('listbox');
    fireEvent.click(within(listbox).getByRole('option', { name: 'Period 2, 12:00–14:00' }));
    // a move made by hand is pinned by default
    expect(within(box).getByLabelText(/Pin here/).checked).toBe(true);
    fireEvent.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(moveExam).toHaveBeenCalledWith('s1', 'e1', { date: '2027-01-12', period: 1, locked: true }));
    expect(await screen.findByText('CSEN501 moved to Tue 12 Jan, 12:00–14:00')).toBeTruthy();
    expect(await screen.findByText('12 Jan 2027')).toBeTruthy();
  });

  it('publishes after a second confirm when there are clashes', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    publishExamSchedule
      .mockRejectedValueOnce({ response: { status: 409, data: { message: 'The timetable has clashes', details: { clashes: 2 } } } })
      .mockResolvedValueOnce(schedule({ status: 'published', publishedAt: '2026-12-06T12:00:00.000Z' }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    let box = await dialog();
    expect(within(box).getByText('Students will see their exam dates and rooms, and each of them gets a notification.')).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('This timetable has 2 clashes. Publish anyway?')).toBeTruthy();
    expect(publishExamSchedule).toHaveBeenLastCalledWith('s1', {});
    box = screen.getByRole('dialog', { name: 'Publish with clashes?' });
    fireEvent.click(within(box).getByRole('button', { name: 'Publish anyway' }));
    await waitFor(() => expect(publishExamSchedule).toHaveBeenLastCalledWith('s1', { acceptClashes: true }));
    expect(await screen.findByText('Exam timetable published. Students can see their exam dates.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Published')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unpublish' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move CSEN501' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Generate again' }).disabled).toBe(true);
  });

  it('unpublishes after a confirm', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule({ status: 'published' }) });
    unpublishExamSchedule.mockResolvedValue(schedule());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Unpublish' }));
    const box = await dialog();
    expect(within(box).getByText('Students will no longer see their exam dates until you publish again.')).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Unpublish' }));
    await waitFor(() => expect(unpublishExamSchedule).toHaveBeenCalledWith('s1'));
    expect(await screen.findByText('Exam timetable unpublished')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
  });

  it('lists the students of each conflict type', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    listExamConflicts.mockImplementation((_id, params) =>
      Promise.resolve(
        params.type === 'clash'
          ? conflictsPage([
              {
                studentId: '61-1001',
                studentDbId: 'u1',
                fullName: 'Mona Ali',
                studentType: 'advising_student',
                exams: [
                  { courseCode: 'CSEN501', date: '2027-01-10T00:00:00.000Z', period: 0, startTime: '09:00' },
                  { courseCode: 'DMET502', date: '2027-01-10T00:00:00.000Z', period: 0, startTime: '09:00' },
                ],
              },
            ])
          : conflictsPage(),
      ),
    );
    renderPage();
    expect(await screen.findByText('Mona Ali')).toBeTruthy();
    expect(screen.getByText('61-1001')).toBeTruthy();
    expect(screen.getByText('CSEN501 · Sun 10 Jan 09:00')).toBeTruthy();
    expect(listExamConflicts).toHaveBeenCalledWith('s1', { type: 'clash', page: 1, limit: 10 });
    fireEvent.click(screen.getByRole('link', { name: /Back to back/ }));
    expect(await screen.findByText('No back to back')).toBeTruthy();
    expect(conflict('backToBack')).toBe(true);
    expect(screen.getByTestId('search').textContent).toContain('conflicts=backToBack');
  });

  it('exports the timetable as CSV', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    const blob = new Blob(['a,b']);
    exportExamSchedule.mockResolvedValue({ blob, fileName: 'exams.csv' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'exams.csv'));
    expect(exportExamSchedule).toHaveBeenCalledWith('s1');
    expect(await screen.findByText('Exam timetable exported')).toBeTruthy();
  });

  it('exports the whole conflict report as CSV', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() }); // 2 clashes, 5 same day
    listExamConflicts.mockResolvedValue({ items: [], meta: { page: 1, limit: 10, total: 0, pages: 1 } });
    const blob = new Blob(['Conflict,Student ID']);
    exportExamConflicts.mockResolvedValue({ blob, fileName: 'exam-conflicts-2026-2027-winter.csv' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Export conflicts' }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'exam-conflicts-2026-2027-winter.csv'));
    expect(exportExamConflicts).toHaveBeenCalledWith('s1');
    expect(await screen.findByText('Conflict report exported')).toBeTruthy();
  });

  it('says why the conflict report cannot be exported, and shows a failed export', async () => {
    const clean = { ...schedule().summary, clashes: 0, sameDay: 0, backToBack: 0 };
    getExamSchedule.mockResolvedValueOnce({ term, defaults, schedule: schedule({ summary: clean }) });
    listExamConflicts.mockResolvedValue({ items: [], meta: { page: 1, limit: 10, total: 0, pages: 1 } });
    const { unmount } = renderPage();
    expect((await screen.findByRole('button', { name: 'Export conflicts' })).disabled).toBe(true);
    unmount();

    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    exportExamConflicts.mockRejectedValue({ response: { data: { message: 'Exam timetable not found' } } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Export conflicts' }));
    expect(await screen.findByText('Exam timetable not found')).toBeTruthy();
    expect(saveBlob).not.toHaveBeenCalled();
  });

  it('loads another term from the selector', async () => {
    renderPage();
    await screen.findByText('No exam timetable yet');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Term' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '2025/2026 Spring' }));
    await waitFor(() => expect(getExamSchedule).toHaveBeenLastCalledWith({ term: 't0' }));
    expect(screen.getByTestId('search').textContent).toContain('term=t0');
  });

  it('shows an error with a retry', async () => {
    getExamSchedule
      .mockRejectedValueOnce({ response: { data: { message: 'Server is down' } } })
      .mockResolvedValueOnce({ term, defaults, schedule: null });
    renderPage();
    expect(await screen.findByText('Server is down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No exam timetable yet')).toBeTruthy();
  });

  it('shows a plain error (not the clash dialog) when publishing fails for another reason', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    publishExamSchedule.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'The exam timetable changed meanwhile. Reload it and try again.' } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('The exam timetable changed meanwhile. Reload it and try again.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/Publish anyway/)).toBeNull();
    expect(publishExamSchedule).toHaveBeenCalledTimes(1);
  });

  it('takes the clash count from the server message', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    publishExamSchedule.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'This timetable has 7 clashes. Fix them or confirm publishing anyway.' } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('This timetable has 7 clashes. Publish anyway?')).toBeTruthy();
  });

  it('reloads the conflicts list after an exam is moved', async () => {
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule({ updatedAt: '2026-12-06T10:00:00.000Z' }) });
    listExamConflicts.mockResolvedValue(conflictsPage());
    moveExam.mockResolvedValue(
      schedule({ updatedAt: '2026-12-06T10:05:00.000Z', exams: [exam({ date: '2027-01-12T00:00:00.000Z' })] }),
    );
    renderPage();
    await screen.findByText('No clashes');
    const before = listExamConflicts.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Move CSEN501' }));
    const box = await dialog();
    fireEvent.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(moveExam).toHaveBeenCalled());
    await waitFor(() => expect(listExamConflicts.mock.calls.length).toBeGreaterThan(before));
  });
});

describe('ExamSchedulePage rooms and roles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ user: { role: 'coordinator' } });
    getExamTerms.mockResolvedValue([]);
    listExamConflicts.mockResolvedValue({ items: [], meta: { page: 1, limit: 10, total: 0, pages: 0 } });
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: null });
  });

  it('sends the rooms and shows their total seats', async () => {
    generateExamSchedule.mockResolvedValue(schedule());
    renderPage();
    await screen.findByText('No exam timetable yet');
    const box = await openSettings();
    fireEvent.click(within(box).getByRole('button', { name: 'Add room' }));
    fireEvent.change(within(box).getByLabelText('Room 1 name'), { target: { value: 'H12' } });
    fireEvent.change(within(box).getByLabelText('Room 1 capacity'), { target: { value: '40' } });
    expect(within(box).getByText('Rooms · 40 seats per period')).toBeTruthy();
    expect(within(box).queryByLabelText('Seats per period')).toBeNull();
    fireEvent.click(within(box).getByRole('button', { name: 'Generate timetable' }));
    await waitFor(() =>
      expect(generateExamSchedule).toHaveBeenCalledWith(
        expect.objectContaining({ rooms: [{ name: 'H12', capacity: 40 }], seatsPerPeriod: null }),
      ),
    );
  });

  it('refuses a room without a capacity before sending', async () => {
    renderPage();
    await screen.findByText('No exam timetable yet');
    const box = await openSettings();
    fireEvent.click(within(box).getByRole('button', { name: 'Add room' }));
    fireEvent.change(within(box).getByLabelText('Room 1 name'), { target: { value: 'H12' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Generate timetable' }));
    expect(await screen.findByText('Each room needs a capacity above 0.')).toBeTruthy();
    expect(generateExamSchedule).not.toHaveBeenCalled();
  });

  it('lets an Administrator generate but not move or publish', async () => {
    useAuth.mockReturnValue({ user: { role: 'administrator' } });
    getExamSchedule.mockResolvedValue({ term, defaults, schedule: schedule() });
    renderPage();
    await screen.findByText('CSEN501');
    expect(screen.getByRole('button', { name: 'Generate again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
  });
});
