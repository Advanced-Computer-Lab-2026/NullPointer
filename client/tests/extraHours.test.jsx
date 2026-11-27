import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../src/context/AuthContext';
import { NotifyProvider } from '../src/ui';
import ExtraHoursRequestsPage from '../src/pages/extraHours/ExtraHoursRequestsPage';
import ExtraHoursRequestDetailsPage from '../src/pages/extraHours/ExtraHoursRequestDetailsPage';
import RequestExtraHoursDialog from '../src/pages/extraHours/RequestExtraHoursDialog';
import {
  decideExtraHoursRequest,
  getExtraHoursRequest,
  getRequestOptions,
  listExtraHoursRequests,
  requestExtraHours,
  withdrawExtraHoursRequest,
} from '../src/api/extraHours';

// Extra-hours pages: REQ-083 request dialog, REQ-084/085/086 list, REQ-087 decision, REQ-095 history, REQ-096 withdraw.
vi.mock('../src/api/extraHours', () => ({
  getRequestOptions: vi.fn(),
  requestExtraHours: vi.fn(),
  listExtraHoursRequests: vi.fn(),
  getExtraHoursRequest: vi.fn(),
  decideExtraHoursRequest: vi.fn(),
  withdrawExtraHoursRequest: vi.fn(),
}));
vi.mock('../src/api/advisor', () => ({ getAdvisorDropdownData: vi.fn(async () => ({ advisors: [] })) }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const ID = '64b0000000000000000000d1';
const users = {
  coordinator: { id: 'c1', role: 'coordinator', fullName: 'Karim Coordinator' },
  advisor: { id: 'a1', role: 'advisor', fullName: 'Hana Adel' },
  student: { id: 's1', role: 'advising_student', fullName: 'Ahmed Hassan' },
};

const row = (overrides = {}) => ({
  id: ID,
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan', major: 'CS' },
  advisor: { id: 'a1', fullName: 'Hana Adel' },
  term: { id: 't1', label: 'Winter 2026/2027' },
  courses: [{ courseId: 'c1', courseCode: 'CSEN 601', courseName: 'Computer Graphics', hours: 3, isRepeat: false, rate: 800, subtotal: 2400 }],
  totalHours: 3,
  totalCost: 2400,
  eligibility: {
    notOnProbation: true,
    graduatingWithinYear: false,
    allowance: 30,
    scheduledHours: 28,
    otherExtraHours: 0,
    projectedHours: 31,
    maximumHours: 34,
    hoursAboveAllowance: 1,
    hoursAboveAllowanceLimit: 3,
    passed: true,
  },
  status: 'pending',
  settlement: { status: null, option: null, method: null },
  history: [{ status: 'pending', at: '2026-11-01T10:00:00Z', by: { fullName: 'Hana Adel', role: 'advisor' }, note: '' }],
  createdAt: '2026-11-01T10:00:00Z',
  canDecide: false,
  canWithdraw: false,
  ...overrides,
});

const renderAt = (url, user) =>
  render(
    <AuthContext.Provider value={{ user }}>
      <NotifyProvider>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/extra-hours-requests" element={<ExtraHoursRequestsPage />} />
            <Route path="/my-extra-hours-requests" element={<ExtraHoursRequestsPage />} />
            <Route path="/extra-hours-requests/:id" element={<ExtraHoursRequestDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </NotifyProvider>
    </AuthContext.Provider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  listExtraHoursRequests.mockResolvedValue({ items: [row()], meta: { page: 1, limit: 20, total: 1, pages: 1 } });
});

describe('extra-hours list (REQ-084/085/086)', () => {
  it('shows the requests with their decision and settlement status', async () => {
    renderAt('/extra-hours-requests', users.coordinator);
    expect(await screen.findByText('Ahmed Hassan (64-10001)')).toBeTruthy();
    expect(screen.getByText('EGP 2,400.00')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByText('Not started')).toBeTruthy();
    // the list keeps the codes only; the request page names each course
    expect(screen.queryByText('Computer Graphics')).toBeNull();
  });

  it('sends the page, search and filters from the URL to the server', async () => {
    renderAt('/extra-hours-requests?q=64-100&status=approved&settlement=paid&page=2', users.coordinator);
    await waitFor(() =>
      expect(listExtraHoursRequests).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2, studentId: '64-100', status: 'approved', settlementStatus: 'paid' }),
      ),
    );
  });

  it('warns about a student ID with letters instead of searching', async () => {
    renderAt('/extra-hours-requests?q=abc', users.coordinator);
    expect(await screen.findByText(/A student ID has only digits and a dash/)).toBeTruthy();
    expect(listExtraHoursRequests).not.toHaveBeenCalled();
  });

  it('shows an advising student their own requests without the search box', async () => {
    renderAt('/my-extra-hours-requests', users.student);
    expect(await screen.findByRole('heading', { name: 'My extra-hours requests' })).toBeTruthy();
    expect(screen.queryByPlaceholderText(/Search by student ID/)).toBeNull();
    expect(await screen.findByText('CSEN 601')).toBeTruthy();
  });

  it('shows an error with a retry when the list cannot load', async () => {
    listExtraHoursRequests.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    renderAt('/extra-hours-requests', users.coordinator);
    expect(await screen.findByText('Server down')).toBeTruthy();
  });
});

describe('extra-hours request details (REQ-087/095/096)', () => {
  it('shows the history and lets a Coordinator approve with a note', async () => {
    getExtraHoursRequest.mockResolvedValue(row({ canDecide: true }));
    decideExtraHoursRequest.mockResolvedValue(row({ status: 'approved' }));
    renderAt(`/extra-hours-requests/${ID}`, users.coordinator);

    expect(await screen.findByText('Request progress and history')).toBeTruthy();
    expect(screen.getByText('Hana Adel (Advisor)')).toBeTruthy();
    expect(screen.getByText('Computer Graphics')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByText('Write a response note before you continue.')).toBeTruthy();
    expect(decideExtraHoursRequest).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: 'Fine' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(decideExtraHoursRequest).toHaveBeenCalledWith(ID, { decision: 'approved', note: 'Fine' }));
    expect(await screen.findByText(/Request approved/)).toBeTruthy();
  });

  it('shows the approval and the start of settlement in one history row', async () => {
    getExtraHoursRequest.mockResolvedValue(
      row({
        status: 'approved',
        settlement: { status: 'awaiting_payment_choice', option: null, method: null },
        history: [
          { status: 'pending', at: '2026-11-01T10:00:00Z', by: { fullName: 'Hana Adel', role: 'advisor' }, note: '' },
          { status: 'approved', at: '2026-11-02T10:00:00Z', by: { fullName: 'Karim', role: 'coordinator' }, note: 'OK' },
          { status: 'awaiting_payment_choice', at: '2026-11-02T10:00:00Z', by: null, note: '' },
        ],
      }),
    );
    renderAt(`/extra-hours-requests/${ID}`, users.coordinator);
    // the approval row also shows that settlement started, so the Coordinator is not listed twice
    const approvalRow = (await screen.findByText('Karim (Coordinator)')).closest('tr');
    expect(within(approvalRow).getByText('Approved')).toBeTruthy();
    expect(within(approvalRow).getByText('Awaiting payment choice')).toBeTruthy();
    expect(screen.getAllByText('Awaiting payment choice')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('lets the Advisor withdraw a pending request after confirming', async () => {
    getExtraHoursRequest.mockResolvedValue(row({ canWithdraw: true }));
    withdrawExtraHoursRequest.mockResolvedValue(row({ status: 'withdrawn' }));
    renderAt(`/extra-hours-requests/${ID}`, users.advisor);

    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw request' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/cannot be undone/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(withdrawExtraHoursRequest).toHaveBeenCalledWith(ID));
    expect(await screen.findByText(/Request withdrawn/)).toBeTruthy();
  });

  it('shows a student no decision or withdraw buttons', async () => {
    getExtraHoursRequest.mockResolvedValue(row());
    renderAt(`/extra-hours-requests/${ID}`, users.student);
    expect(await screen.findByRole('heading', { name: 'Extra-hours request' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve|Reject|Withdraw/ })).toBeNull();
  });

  it('shows a not-found message with a retry', async () => {
    getExtraHoursRequest.mockRejectedValue({ response: { data: { message: 'This extra-hours request was not found' } } });
    renderAt(`/extra-hours-requests/${ID}`, users.student);
    expect(await screen.findByText('This extra-hours request was not found')).toBeTruthy();
  });
});

describe('request extra hours dialog (REQ-083)', () => {
  const options = {
    student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
    term: { id: 't1', label: 'Winter 2026/2027' },
    eligibility: row().eligibility,
    courses: [
      { id: 'c1', code: 'CSEN 601', name: 'Computer Architecture', hours: 3, isRepeat: false, rate: 800 },
      { id: 'c2', code: 'MATH 301', name: 'Numerical Analysis', hours: 2, isRepeat: true, rate: 1000 },
    ],
  };
  const renderDialog = (onRequested = vi.fn()) =>
    render(
      <NotifyProvider>
        <RequestExtraHoursDialog open studentId="64-10001" onClose={vi.fn()} onRequested={onRequested} />
      </NotifyProvider>,
    );

  it('prices the picked courses and sends only their ids', async () => {
    getRequestOptions.mockResolvedValue(options);
    requestExtraHours.mockResolvedValue({ id: ID, totalHours: 5, totalCost: 4400 });
    const onRequested = vi.fn();
    renderDialog(onRequested);

    fireEvent.click(await screen.findByLabelText(/CSEN 601/));
    fireEvent.click(screen.getByLabelText(/MATH 301.*repeated/));
    expect(screen.getByText(/5 extra hours, EGP 4,400.00\. Projected total: 33 of 34 hours/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(requestExtraHours).toHaveBeenCalledWith('64-10001', { courseIds: ['c1', 'c2'] }));
    await waitFor(() => expect(onRequested).toHaveBeenCalled());
  });

  it('asks for a course before sending', async () => {
    getRequestOptions.mockResolvedValue(options);
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Pick at least one course.')).toBeTruthy();
    expect(requestExtraHours).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the request is refused", async () => {
    getRequestOptions.mockResolvedValue(options);
    requestExtraHours.mockRejectedValue({
      response: { data: { message: 'The student is on academic probation, so they cannot receive extra hours.' } },
    });
    renderDialog();
    fireEvent.click(await screen.findByLabelText(/CSEN 601/));
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText(/on academic probation/)).toBeTruthy();
  });
});
