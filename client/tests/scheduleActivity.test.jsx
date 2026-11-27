import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';
import ScheduleActivityPage from '../src/pages/scheduleActivity/ScheduleActivityPage';
import { exportScheduleActivity, listScheduleActivity } from '../src/api/scheduleActivity';
import { NotifyProvider } from '../src/ui';
import http from '../src/api/http';
import { saveBlob } from '../src/pages/scheduleActivity/scheduleActivityOptions';

// REQ-123 schedule activity history, REQ-124 filters by action and date range, REQ-125 search, REQ-126 CSV export.
vi.mock('../src/api/scheduleActivity', () => ({ listScheduleActivity: vi.fn(), exportScheduleActivity: vi.fn() }));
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
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/schedule-activity" element={<><ScheduleActivityPage /><Probe /></>} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );
const lastParams = () => listScheduleActivity.mock.calls.at(-1)[0];
const exportButton = () => screen.getByRole('button', { name: 'Export CSV' });

async function pickAction(label) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Action' }));
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: label }));
}

describe('ScheduleActivityPage', () => {
  beforeEach(() => {
    listScheduleActivity.mockReset();
    exportScheduleActivity.mockReset();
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

  it('keeps every REQ-123 fact visible in the merged cells', async () => {
    renderAt();
    await screen.findAllByText('Ahmed Hassan');
    expect(screen.getByRole('columnheader', { name: 'Student' })).toBeTruthy();
    const row = screen.getByText('v3').closest('tr');
    expect(within(row).getByText('Ahmed Hassan')).toBeTruthy();
    expect(within(row).getByText('64-10001')).toBeTruthy();
    expect(within(row).getByText('Reopened')).toBeTruthy();
    expect(within(row).getByText('Hana Adel')).toBeTruthy();
    expect(within(row).getByText('hana@guc.edu.eg')).toBeTruthy();
    expect(within(row).getByText('Advisor')).toBeTruthy();
    expect(within(row).getByText('5 Nov 2026, 09:30')).toBeTruthy();
    expect(within(row).getByText('Wrong group')).toBeTruthy();
  });

  it('shows a long reason on one line with the full text in a tooltip', async () => {
    const long = 'The student asked to move the tutorial group because of a clash with the bachelor project meeting';
    listScheduleActivity.mockResolvedValue(page([entry({ action: 'reopened', reason: long })]));
    renderAt();
    const cell = await screen.findByText(long);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseOver(cell);
    expect((await screen.findByRole('tooltip')).textContent).toBe(long);
  });

  it('opens a student timeline when a row is selected', async () => {
    renderAt('/schedule-activity?action=reopened&page=2');
    await screen.findAllByText('Ahmed Hassan');
    fireEvent.click(screen.getByText('v3'));
    await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ student: 's1', action: 'reopened', page: 1 })));
    expect(screen.getByTestId('search').textContent).toBe('?action=reopened&student=s1');
    expect(screen.getByText('Showing the history of one student')).toBeTruthy();
    const calls = listScheduleActivity.mock.calls.length;
    fireEvent.click(screen.getAllByText('Hana Adel')[0]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(listScheduleActivity.mock.calls.length).toBe(calls);
  });

  it('does nothing when the row has no student', async () => {
    listScheduleActivity.mockResolvedValue(page([entry({ student: null })]));
    renderAt();
    await screen.findByText('Hana Adel');
    fireEvent.click(screen.getByText('Hana Adel'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  describe('search (REQ-125)', () => {
    const searchBox = () => screen.getByRole('textbox', { name: 'Search by student ID, staff name or email' });

    it('writes q to the URL and calls the API with it', async () => {
      renderAt();
      await screen.findAllByText('Ahmed Hassan');
      expect(lastParams().q).toBeUndefined();
      fireEvent.change(searchBox(), { target: { value: ' hana@guc.edu.eg ' } });
      await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ q: 'hana@guc.edu.eg', page: 1 })));
      expect(screen.getByTestId('search').textContent).toContain('q=');
    });

    it('sends at most 100 characters', async () => {
      renderAt(`/schedule-activity?q=${'a'.repeat(150)}`);
      await screen.findAllByText('Ahmed Hassan');
      expect(lastParams().q).toBe('a'.repeat(100));
    });

    it('counts the search as a filter and clears it on reset', async () => {
      listScheduleActivity.mockResolvedValue(page([]));
      renderAt('/schedule-activity?q=nobody');
      expect(await screen.findByText('No activity matches these filters')).toBeTruthy();
      expect(lastParams().q).toBe('nobody');
      fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
      expect(await screen.findByText('No schedule activity yet')).toBeTruthy();
      expect(lastParams().q).toBeUndefined();
      expect(screen.getByTestId('search').textContent).not.toContain('q=');
      expect(searchBox().value).toBe('');
    });
  });

  describe('export (REQ-126)', () => {
    let click;
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:csv');
      URL.revokeObjectURL = vi.fn();
      click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    });
    afterEach(() => click.mockRestore());

    it('warns when the history is longer than the export limit (newest 5,000 rows only)', async () => {
      listScheduleActivity.mockResolvedValue({ items: [entry()], meta: { page: 1, limit: 20, total: 6200, pages: 310 } });
      exportScheduleActivity.mockResolvedValue({ blob: new Blob(['a,b']), fileName: 'f.csv' });
      renderAt('/schedule-activity');
      await screen.findAllByText('Ahmed Hassan');
      fireEvent.click(exportButton());
      expect(await screen.findByText('Exported the newest 5,000 of 6,200 entries. Narrow the filters to export the rest.')).toBeTruthy();
      expect(screen.queryByText('Schedule activity exported')).toBeNull();
    });

    it('exports the current filters and search, without the page, and downloads the file', async () => {
      const blob = new Blob(['a,b'], { type: 'text/csv' });
      exportScheduleActivity.mockResolvedValue({ blob, fileName: 'schedule-activity-2026-11-13.csv' });
      renderAt('/schedule-activity?student=s1&action=reopened&from=2026-11-01&to=2026-11-03&q=hana&page=2');
      await screen.findAllByText('Ahmed Hassan');
      fireEvent.click(exportButton());
      expect(await screen.findByText('Schedule activity exported')).toBeTruthy();
      expect(exportScheduleActivity).toHaveBeenCalledWith({
        student: 's1',
        action: 'reopened',
        from: dayjs('2026-11-01').startOf('day').toISOString(),
        to: dayjs('2026-11-03').endOf('day').toISOString(),
        q: 'hana',
      });
      expect(exportScheduleActivity.mock.calls[0][0]).not.toHaveProperty('page');
      expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
      expect(click).toHaveBeenCalledTimes(1);
      expect(click.mock.contexts[0].download).toBe('schedule-activity-2026-11-13.csv');
    });

    it('shows the server message when the export fails', async () => {
      exportScheduleActivity.mockRejectedValue({ response: { data: { message: 'Student not found' } } });
      renderAt();
      await screen.findAllByText('Ahmed Hassan');
      fireEvent.click(exportButton());
      expect(await screen.findByText('Student not found')).toBeTruthy();
      expect(click).not.toHaveBeenCalled();
      await waitFor(() => expect(exportButton().disabled).toBe(false));
    });

    it('is disabled while the date range is invalid', async () => {
      renderAt('/schedule-activity?from=2026-11-05&to=2026-11-01');
      expect(await screen.findByText('Pick a date on or after the From date.')).toBeTruthy();
      expect(exportButton().disabled).toBe(true);
    });

    it('is disabled with a tooltip when there is nothing to export', async () => {
      listScheduleActivity.mockResolvedValue(page([]));
      renderAt();
      expect(await screen.findByText('No schedule activity yet')).toBeTruthy();
      expect(exportButton().disabled).toBe(true);
      expect(screen.getByLabelText('Nothing to export')).toBeTruthy();
    });
  });
});
describe('REQ-125/126 edge cases (tester)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listScheduleActivity.mockResolvedValue(page([entry()]));
    URL.createObjectURL = vi.fn(() => 'blob:csv');
    URL.revokeObjectURL = vi.fn();
  });

  it('sends the list and the export the same filters (one params builder)', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    exportScheduleActivity.mockResolvedValue({ blob: new Blob(['x']), fileName: 'f.csv' });
    renderAt('/schedule-activity?action=processed&from=2026-11-01&q=%20karim%20&page=2');
    await screen.findAllByText('Ahmed Hassan');
    fireEvent.click(exportButton());
    await screen.findByText('Schedule activity exported');
    const { page: listPage, ...listFilters } = listScheduleActivity.mock.calls.at(-1)[0];
    expect(listPage).toBe(2);
    expect(exportScheduleActivity.mock.calls[0][0]).toEqual(listFilters);
    expect(listFilters.q).toBe('karim');
    HTMLAnchorElement.prototype.click.mockRestore();
  });

  it('runs one export at a time (button disabled while it runs)', async () => {
    let finish;
    exportScheduleActivity.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderAt();
    await screen.findAllByText('Ahmed Hassan');
    fireEvent.click(exportButton());
    await waitFor(() => expect(exportButton().disabled).toBe(true));
    fireEvent.click(exportButton());
    expect(exportScheduleActivity).toHaveBeenCalledTimes(1);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    finish({ blob: new Blob(['x']), fileName: 'f.csv' });
    await waitFor(() => expect(exportButton().disabled).toBe(false));
    HTMLAnchorElement.prototype.click.mockRestore();
  });

  it('saveBlob revokes the object URL and removes the link', () => {
    vi.useFakeTimers();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    saveBlob(new Blob(['x']), 'f.csv');
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:csv');
    click.mockRestore();
    vi.useRealTimers();
  });

  describe('exportScheduleActivity (real API helper)', () => {
    let api;
    beforeEach(async () => {
      api = await vi.importActual('../src/api/scheduleActivity');
    });
    afterEach(() => delete http.get);

    it('reads the file name from Content-Disposition and sends responseType blob', async () => {
      const blob = new Blob(['x']);
      http.get = vi.fn().mockResolvedValue({ data: blob, headers: { 'content-disposition': 'attachment; filename="schedule-activity-2026-11-14.csv"' } });
      const result = await api.exportScheduleActivity({ q: 'a' });
      expect(http.get).toHaveBeenCalledWith('/schedule-activity/export', { params: { q: 'a' }, responseType: 'blob' });
      expect(result).toEqual({ blob, fileName: 'schedule-activity-2026-11-14.csv' });
    });

    it('turns a JSON error Blob back into JSON (404 student)', async () => {
      const error = { response: { status: 404, data: new Blob([JSON.stringify({ success: false, message: 'Student not found' })]) } };
      http.get = vi.fn().mockRejectedValue(error);
      await expect(api.exportScheduleActivity({ student: '99-99999' })).rejects.toBe(error);
      expect(error.response.data.message).toBe('Student not found');
    });

    it('keeps a non-JSON error Blob as it is', async () => {
      const data = new Blob(['<html>bad gateway</html>']);
      const error = { response: { status: 502, data } };
      http.get = vi.fn().mockRejectedValue(error);
      await expect(api.exportScheduleActivity()).rejects.toBe(error);
      expect(error.response.data).toBe(data);
    });
  });
});
