import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import MandatoryRemovalsPage from '../src/pages/mandatoryRemovals/MandatoryRemovalsPage';
import MandatoryRemovalDetailsPage from '../src/pages/mandatoryRemovals/MandatoryRemovalDetailsPage';
import { routes } from '../src/areas/mandatoryRemovals';
import {
  decideMandatoryRemoval,
  getMandatoryRemoval,
  listMandatoryRemovals,
} from '../src/api/mandatoryRemovals';

// REQ-068 (open a request from the list and see its details) and REQ-069 (approve or reject it with a response note).
vi.mock('../src/api/mandatoryRemovals', () => ({
  listMandatoryRemovals: vi.fn(),
  getMandatoryRemoval: vi.fn(),
  decideMandatoryRemoval: vi.fn(),
}));
vi.mock('../src/api/advisor', () => ({ getAdvisorDropdownData: vi.fn(async () => ({ advisors: [] })) }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const details = (overrides = {}) => ({
  id: 'r1',
  status: 'pending',
  reason: 'makeup_eligibility',
  note: 'The first makeup is still open.',
  decisionNote: null,
  courseCode: 'CSEN 301',
  courseName: 'Operating Systems',
  student: {
    id: 's1',
    studentId: '64-10003',
    fullName: 'Mariam Khaled',
    email: 'mariam.khaled@student.guc.edu.eg',
    major: 'CS',
    currentSemester: 5,
  },
  advisor: { id: 'a1', fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
  term: { id: 't1', label: 'Winter 2026/2027' },
  createdAt: '2026-11-09T10:00:00Z',
  decidedAt: null,
  decidedBy: null,
  history: [
    { action: 'requested', at: '2026-11-09T10:00:00Z', note: 'The first makeup is still open.', by: { fullName: 'Hana Adel', role: 'advisor' } },
  ],
  checks: { completedHours: 120, deferralHoursThreshold: 157, failedCourses: 3, courseReason: 'failed', courseSitting: 'first_makeup' },
  canDecide: true,
  ...overrides,
});
const decided = (status, note) =>
  details({
    status,
    decisionNote: note,
    decidedAt: '2026-11-10T09:00:00Z',
    decidedBy: { id: 'c1', fullName: 'Coordinator One' },
    canDecide: false,
    history: [
      ...details().history,
      { action: status, at: '2026-11-10T09:00:00Z', note, by: { fullName: 'Coordinator One', role: 'coordinator' } },
    ],
  });

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname + location.search}</div>;
}
const renderAt = (url = '/mandatory-removals/r1') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/mandatory-removals" element={<MandatoryRemovalsPage />} />
          <Route path="/mandatory-removals/:id" element={<MandatoryRemovalDetailsPage />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </NotifyProvider>,
  );
const NOTE = 'Response note';

beforeEach(() => {
  vi.clearAllMocks();
  getMandatoryRemoval.mockResolvedValue(details());
});

describe('REQ-068 the details of a removal request', () => {
  it('shows the student, course, reason, advisor, term, note and history', async () => {
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Removal of CSEN 301' })).toBeTruthy();
    expect(getMandatoryRemoval).toHaveBeenCalledWith('r1');
    expect(screen.getByText('Mariam Khaled (64-10003)')).toBeTruthy();
    expect(screen.getByText('CS, semester 5')).toBeTruthy();
    expect(screen.getByText('CSEN 301 - Operating Systems')).toBeTruthy();
    expect(screen.getByText('Winter 2026/2027')).toBeTruthy();
    expect(screen.getByText('Makeup eligibility')).toBeTruthy();
    expect(screen.getByText('Hana Adel (advisor1@guc.edu.eg)')).toBeTruthy();
    expect(screen.getAllByText('The first makeup is still open.').length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'When' })).toBeTruthy();
    expect(screen.getByText('Requested')).toBeTruthy();
  });

  it("shows what the student's record says to check the reason", async () => {
    renderAt();
    await screen.findByRole('heading', { name: 'Removal of CSEN 301' });
    expect(screen.getByText('120 (a deferral needs more than 157)')).toBeTruthy();
    expect(screen.getByText('3 (a second makeup needs one or two)')).toBeTruthy();
    expect(screen.getByText('Failed (first makeup)')).toBeTruthy();
  });

  it('knows an unattended course', async () => {
    getMandatoryRemoval.mockResolvedValue(details({ checks: { ...details().checks, courseReason: 'unattended', courseSitting: null } }));
    renderAt();
    expect(await screen.findByText('Unattended')).toBeTruthy();
  });

  it('shows an error with a way to try again', async () => {
    const user = userEvent.setup();
    getMandatoryRemoval.mockRejectedValueOnce({ response: { data: { message: 'This removal request was not found' } } });
    renderAt();
    expect(await screen.findByText('This removal request was not found')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Removal of CSEN 301' })).toBeTruthy();
    expect(getMandatoryRemoval).toHaveBeenCalledTimes(2);
  });

  it('opens from the list by clicking the row', async () => {
    const user = userEvent.setup();
    listMandatoryRemovals.mockResolvedValue({
      items: [{ ...details(), advisor: details().advisor }],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    renderAt('/mandatory-removals?status=pending&q=mariam');
    await user.click(await screen.findByText('Mariam Khaled (64-10003)'));
    expect(await screen.findByRole('heading', { name: 'Removal of CSEN 301' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/mandatory-removals/r1');
    expect(getMandatoryRemoval).toHaveBeenCalledWith('r1');
  });

  it('opens from the list with the Open button, one step only', async () => {
    const user = userEvent.setup();
    listMandatoryRemovals.mockResolvedValue({ items: [details()], meta: { page: 1, limit: 20, total: 1, pages: 1 } });
    renderAt('/mandatory-removals');
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    expect(await screen.findByRole('heading', { name: 'Removal of CSEN 301' })).toBeTruthy();
    expect(getMandatoryRemoval).toHaveBeenCalledTimes(1);
  });

  it('is a page for the Coordinator only', () => {
    const route = routes.find((item) => item.path === '/mandatory-removals/:id');
    expect(route.roles).toEqual(['coordinator']);
  });
});

describe('REQ-069 approve or reject', () => {
  it('asks for a response note before anything else', async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByRole('heading', { name: 'Removal of CSEN 301' });
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.getByText('Write a response note for the advisor')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yes, approve' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.queryByRole('button', { name: 'Yes, reject' })).toBeNull();
    expect(decideMandatoryRemoval).not.toHaveBeenCalled();
  });

  it('approves in two steps on the page, with no pop-up, and shows the decision', async () => {
    const user = userEvent.setup();
    decideMandatoryRemoval.mockResolvedValue(decided('approved', 'Approved: the first makeup applies.'));
    renderAt();
    await screen.findByRole('heading', { name: 'Removal of CSEN 301' });

    await user.type(screen.getByRole('textbox', { name: new RegExp(NOTE, 'i') }), '  Approved: the first makeup applies.  ');
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    // the consequence is stated, nothing is sent yet, and no dialog opened
    expect(screen.getByText(/CSEN 301 will be removed from the mandatory courses of Mariam Khaled/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(decideMandatoryRemoval).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() =>
      expect(decideMandatoryRemoval).toHaveBeenCalledWith('r1', {
        decision: 'approved',
        note: 'Approved: the first makeup applies.',
      }),
    );
    expect(await screen.findByText('Coordinator One')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: new RegExp(NOTE, 'i') })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(await screen.findByText(/Removal approved. CSEN 301 is no longer mandatory for Mariam Khaled/)).toBeTruthy();
  });

  it('rejects in two steps and says the course stays mandatory', async () => {
    const user = userEvent.setup();
    decideMandatoryRemoval.mockResolvedValue(decided('rejected', 'It is not a restricted pair.'));
    renderAt();
    await screen.findByRole('heading', { name: 'Removal of CSEN 301' });

    await user.type(screen.getByRole('textbox', { name: new RegExp(NOTE, 'i') }), 'It is not a restricted pair.');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByText('CSEN 301 stays mandatory for Mariam Khaled.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Yes, reject' }));
    await waitFor(() =>
      expect(decideMandatoryRemoval).toHaveBeenCalledWith('r1', {
        decision: 'rejected',
        note: 'It is not a restricted pair.',
      }),
    );
    expect(await screen.findByText(/Removal rejected. CSEN 301 stays mandatory./)).toBeTruthy();
    expect(screen.getAllByText('It is not a restricted pair.').length).toBeGreaterThan(0);
  });

  it('can be cancelled before the decision is sent', async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByRole('heading', { name: 'Removal of CSEN 301' });
    await user.type(screen.getByRole('textbox', { name: new RegExp(NOTE, 'i') }), 'Not sure yet');
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: new RegExp(NOTE, 'i') }).value).toBe('Not sure yet');
    expect(decideMandatoryRemoval).not.toHaveBeenCalled();
  });

  it('shows a decided request read-only, without the decision form', async () => {
    getMandatoryRemoval.mockResolvedValue(decided('rejected', 'Not a restricted pair'));
    renderAt();
    expect(await screen.findByText('Coordinator One')).toBeTruthy();
    expect(screen.getByText('Not a restricted pair', { selector: 'dd' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: new RegExp(NOTE, 'i') })).toBeNull();
  });

  it('shows the server message and reloads when someone decided it first (409)', async () => {
    const user = userEvent.setup();
    decideMandatoryRemoval.mockRejectedValue({
      response: { status: 409, data: { message: 'This request was decided meanwhile. Reload it to see what happened' } },
    });
    renderAt();
    await screen.findByRole('heading', { name: 'Removal of CSEN 301' });
    getMandatoryRemoval.mockResolvedValue(decided('approved', 'Done by someone else'));
    await user.type(screen.getByRole('textbox', { name: new RegExp(NOTE, 'i') }), 'My decision');
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    expect(await screen.findByText('This request was decided meanwhile. Reload it to see what happened')).toBeTruthy();
    await waitFor(() => expect(getMandatoryRemoval).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Done by someone else', { selector: 'dd' })).toBeTruthy();
  });

  it('keeps the note and the form when the decision is refused for another reason', async () => {
    const user = userEvent.setup();
    decideMandatoryRemoval.mockRejectedValue({
      response: { status: 400, data: { message: 'Validation failed', details: [{ path: 'note', message: 'The response note can have at most 500 characters' }] } },
    });
    renderAt();
    await screen.findByRole('heading', { name: 'Removal of CSEN 301' });
    await user.type(screen.getByRole('textbox', { name: new RegExp(NOTE, 'i') }), 'A note');
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    expect(await screen.findByText('The response note can have at most 500 characters')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: new RegExp(NOTE, 'i') }).value).toBe('A note');
    expect(getMandatoryRemoval).toHaveBeenCalledTimes(1);
  });
});
