import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import PendingWorkPage from '../src/pages/dashboard/PendingWorkPage';
import PendingWorkWidget from '../src/pages/dashboard/PendingWorkWidget';
import { getPendingWorkSummary, listPendingWorkStudents } from '../src/api/dashboard';

// REQ-122 pending-work dashboard and its home widget.
vi.mock('../src/api/dashboard', () => ({ getPendingWorkSummary: vi.fn(), listPendingWorkStudents: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const summary = {
  totals: { students: 42, blocked: 7, awaitingAction: 11, completedSwaps: 5 },
  byStudentType: [
    {
      key: 'advising_student',
      label: 'Advising students',
      students: 12,
      blocked: 4,
      awaitingAction: 6,
      statuses: [{ status: 'Pending Approval', count: 4 }],
    },
    { key: 'normal_student', label: 'Normal students', students: 30, blocked: 3, awaitingAction: 5, statuses: [] },
  ],
  byRequestType: [
    { key: 'swap', label: 'Swap requests', awaitingAction: 3, completed: 5 },
    { key: 'extra_hours', label: 'Extra-hours requests', awaitingAction: 2, completed: 1 },
  ],
  byAdvisor: [
    { advisorId: 'a1', name: 'Hana Adel', email: 'hana@guc.edu.eg', students: 8, blocked: 2, awaitingAction: 3 },
    { advisorId: null, name: null, email: null, students: 4, blocked: 2, awaitingAction: 1 },
  ],
};
const student = {
  id: 's1',
  studentId: '64-10001',
  fullName: 'Ahmed Hassan',
  studentType: 'advising_student',
  workflowStatus: 'Pending Approval',
  blockingStep: 'Approval pending',
  advisor: { id: 'a1', name: 'Hana Adel', email: 'hana@guc.edu.eg' },
  requests: [
    { key: 'extra_hours', label: 'Extra-hours request', status: 'pending', awaitingAction: true },
    { key: 'swap', label: 'Swap request', status: 'completed', awaitingAction: false },
  ],
  awaitingAction: true,
};

function Probe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}
const renderAt = (url = '/pending-work') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/pending-work" element={<><PendingWorkPage /><Probe /></>} />
        <Route path="/students/:id" element={<Probe />} />
        <Route path="/" element={<><PendingWorkWidget /><Probe /></>} />
      </Routes>
    </MemoryRouter>,
  );
const lastParams = () => listPendingWorkStudents.mock.calls.at(-1)[0];

describe('PendingWorkPage', () => {
  beforeEach(() => {
    getPendingWorkSummary.mockReset();
    listPendingWorkStudents.mockReset();
    getPendingWorkSummary.mockResolvedValue(summary);
    listPendingWorkStudents.mockResolvedValue({ items: [student], meta: { page: 1, limit: 20, total: 1, pages: 1 } });
  });

  it('renders the totals and the groupings', async () => {
    renderAt();
    expect(await screen.findByText('42')).toBeTruthy();
    expect(screen.getByText('Requests awaiting action')).toBeTruthy();
    expect(screen.getByText('11')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Advising students' })).toBeTruthy();
    expect(screen.getByText('12 students, 4 blocked, 6 awaiting action')).toBeTruthy();
    expect(screen.getByText('× 4')).toBeTruthy();
    expect(screen.getAllByText('Swap requests').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Unassigned').length).toBeGreaterThan(0);
  });

  it('loads the students table and opens a student', async () => {
    renderAt();
    expect(await screen.findByText('64-10001')).toBeTruthy();
    expect(screen.getByText('Extra-hours request')).toBeTruthy();
    expect(screen.queryByText('Swap request')).toBeNull();
    expect(screen.getByText('Approval pending')).toBeTruthy();
    fireEvent.click(screen.getByText('Ahmed Hassan'));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/students/s1'));
  });

  it('filters the students by request type and by advisor from the summary rows', async () => {
    renderAt();
    await screen.findByText('64-10001');
    fireEvent.click(screen.getByText('Extra-hours requests'));
    await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ requestType: 'extra_hours' })));
    const unassignedRow = screen.getAllByText('Unassigned').find((el) => el.closest('tr'));
    fireEvent.click(unassignedRow);
    await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ requestType: 'extra_hours', advisor: 'none' })));
    expect(screen.getByTestId('location').textContent).toContain('advisor=none');
  });

  it('shows an error with retry for the summary and for the students', async () => {
    getPendingWorkSummary.mockRejectedValueOnce({ response: { data: { message: 'Could not load the summary' } } });
    listPendingWorkStudents.mockRejectedValueOnce({ response: { data: { message: 'Could not load the students' } } });
    renderAt();
    expect((await screen.findAllByText('Could not load the summary')).length).toBe(4);
    expect(await screen.findByText('Could not load the students')).toBeTruthy();
    const retries = screen.getAllByRole('button', { name: 'Try again' });
    retries.forEach((button) => fireEvent.click(button));
    expect(await screen.findByText('42')).toBeTruthy();
    expect(await screen.findByText('64-10001')).toBeTruthy();
  });

  it('shows the students empty state', async () => {
    listPendingWorkStudents.mockResolvedValue({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
    renderAt('/pending-work?advisor=a1');
    expect(await screen.findByText('No students match these filters')).toBeTruthy();
    expect(lastParams()).toEqual(expect.objectContaining({ advisor: 'a1' }));
  });
});

describe('PendingWorkWidget', () => {
  beforeEach(() => {
    getPendingWorkSummary.mockReset();
  });

  it('shows the three numbers and links to the dashboard', async () => {
    getPendingWorkSummary.mockResolvedValue(summary);
    renderAt('/');
    expect(await screen.findByText('7')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByText('42')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'View pending work' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/pending-work'));
  });

  it('shows an error with retry', async () => {
    getPendingWorkSummary.mockRejectedValueOnce({ response: { data: { message: 'Could not load' } } });
    getPendingWorkSummary.mockResolvedValueOnce(summary);
    renderAt('/');
    expect(await screen.findByText('Could not load')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('11')).toBeTruthy();
  });
});
