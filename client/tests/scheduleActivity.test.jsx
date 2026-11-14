import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';
import ScheduleActivityPage from '../src/pages/scheduleActivity/ScheduleActivityPage';
import { listScheduleActivity } from '../src/api/scheduleActivity';

// REQ-123 schedule activity history, REQ-124 filters by action and date range.
vi.mock('../src/api/scheduleActivity', () => ({ listScheduleActivity: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const entry = (overrides = {}) => ({
  id: 'e1',
  student: { id: 's1', studentId: '64-10001', fullName: 'Ahmed Hassan' },
  action: 'processed',
  version: 2,
  staffName: 'Hana Adel',
  staffEmail: 'hana@guc.edu.eg',
  staffRole: 'advisor',
  reason: '',
  createdAt: '2026-11-05T09:30:00',
  ...overrides,
});
const page = (items, extra = {}) => ({ items, meta: { page: 1, limit: 20, total: items.length, pages: 1 }, ...extra });

function Probe() {
  const location = useLocation();
  return <div data-testid="search">{location.search}</div>;
}
const renderAt = (url = '/schedule-activity') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/schedule-activity" element={<><ScheduleActivityPage /><Probe /></>} />
      </Routes>
    </MemoryRouter>,
  );
const lastParams = () => listScheduleActivity.mock.calls.at(-1)[0];

async function pickAction(label) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Action' }));
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: label }));
}

describe('ScheduleActivityPage', () => {
  beforeEach(() => {
    listScheduleActivity.mockReset();
    listScheduleActivity.mockResolvedValue(page([entry(), entry({ id: 'e2', action: 'reopened', version: 3, reason: 'Wrong group' })]));
  });

  it('renders the history rows', async () => {
    renderAt();
    expect(await screen.findAllByText('Ahmed Hassan')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Schedule activity' })).toBeTruthy();
    expect(screen.getAllByText('64-10001')).toHaveLength(2);
    expect(screen.getAllByText('5 Nov 2026, 09:30')).toHaveLength(2);
    expect(screen.getByText('Processed')).toBeTruthy();
    expect(screen.getByText('Reopened')).toBeTruthy();
    expect(screen.getByText('v3')).toBeTruthy();
    expect(screen.getByText('Wrong group')).toBeTruthy();
    expect(screen.getAllByText('Advisor')).toHaveLength(2);
    expect(screen.getAllByText('hana@guc.edu.eg')).toHaveLength(2);
    expect(lastParams()).toEqual(expect.objectContaining({ page: 1, action: undefined, from: undefined, to: undefined }));
  });

  it('calls the API with the action filter', async () => {
    renderAt();
    await screen.findAllByText('Ahmed Hassan');
    await pickAction('Reopened');
    await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ action: 'reopened' })));
    expect(screen.getByTestId('search').textContent).toContain('action=reopened');
  });

  it('sends the date range as the start and end of the local days', async () => {
    renderAt('/schedule-activity?from=2026-11-01&to=2026-11-03');
    await screen.findAllByText('Ahmed Hassan');
    expect(lastParams()).toEqual(
      expect.objectContaining({
        from: dayjs('2026-11-01').startOf('day').toISOString(),
        to: dayjs('2026-11-03').endOf('day').toISOString(),
      }),
    );
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-04' } });
    await waitFor(() => expect(lastParams().to).toBe(dayjs('2026-11-04').endOf('day').toISOString()));
  });

  it('ignores an invalid date in the URL instead of crashing', async () => {
    renderAt('/schedule-activity?from=yesterday&to=2026-11-03');
    await screen.findAllByText('Ahmed Hassan');
    expect(lastParams().from).toBeUndefined();
    expect(lastParams().to).toBe(dayjs('2026-11-03').endOf('day').toISOString());
  });

  it('shows the server message when the student is not found', async () => {
    listScheduleActivity.mockRejectedValue({ response: { data: { message: 'Student not found' } } });
    renderAt('/schedule-activity?student=99-99999');
    expect(await screen.findByText('Student not found')).toBeTruthy();
    expect(screen.getByText('Showing the history of one student')).toBeTruthy();
  });

  it('does not call the API when To is before From', async () => {
    renderAt('/schedule-activity?from=2026-11-05');
    await screen.findAllByText('Ahmed Hassan');
    const calls = listScheduleActivity.mock.calls.length;
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-01' } });
    expect(await screen.findByText('Pick a date on or after the From date.')).toBeTruthy();
    expect(listScheduleActivity.mock.calls.length).toBe(calls);
  });

  it('shows the student banner and removes the student with "Show all students"', async () => {
    listScheduleActivity.mockResolvedValue(page([entry()], { student: { id: 's1', studentId: '64-10001', fullName: 'Ahmed Hassan' } }));
    renderAt('/schedule-activity?student=s1');
    expect(await screen.findByText('Showing the history of Ahmed Hassan (64-10001)')).toBeTruthy();
    expect(lastParams()).toEqual(expect.objectContaining({ student: 's1' }));
    listScheduleActivity.mockResolvedValue(page([entry()]));
    fireEvent.click(screen.getByRole('button', { name: 'Show all students' }));
    await waitFor(() => expect(lastParams().student).toBeUndefined());
    expect(screen.queryByText(/Showing the history of/)).toBeNull();
  });

  it('shows the error and retries', async () => {
    listScheduleActivity.mockRejectedValueOnce({ response: { data: { message: 'Student not found' } } });
    renderAt('/schedule-activity?student=missing');
    expect(await screen.findByText('Student not found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findAllByText('Ahmed Hassan')).not.toHaveLength(0);
  });

  it('shows the empty states, with and without filters', async () => {
    listScheduleActivity.mockResolvedValue(page([]));
    renderAt();
    expect(await screen.findByText('No schedule activity yet')).toBeTruthy();
    await pickAction('Processed');
    expect(await screen.findByText('No activity matches these filters')).toBeTruthy();
    const clear = screen.getAllByRole('button', { name: 'Clear filters' });
    fireEvent.click(clear.at(-1));
    expect(await screen.findByText('No schedule activity yet')).toBeTruthy();
  });
});
