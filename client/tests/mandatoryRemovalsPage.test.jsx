import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import MandatoryRemovalsPage from '../src/pages/mandatoryRemovals/MandatoryRemovalsPage';
import { routes, navItems } from '../src/areas/mandatoryRemovals';
import { listMandatoryRemovals } from '../src/api/mandatoryRemovals';

// REQ-065 (list), REQ-066 (search) and REQ-067 (filters) of the mandatory-course removal requests.
vi.mock('../src/api/mandatoryRemovals', () => ({ listMandatoryRemovals: vi.fn() }));
vi.mock('../src/api/advisor', () => ({
  getAdvisorDropdownData: vi.fn(async () => ({
    advisors: [
      { _id: 'a2', fullName: 'Salma Nabil' },
      { _id: 'a1', fullName: 'Hana Adel' },
    ],
  })),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const item = (overrides = {}) => ({
  id: 'r1',
  status: 'pending',
  reason: 'makeup_eligibility',
  note: 'Still has a first makeup',
  decisionNote: null,
  courseCode: 'CSEN 301',
  courseName: 'Operating Systems',
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
  advisor: { id: 'a1', fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
  term: { id: 't1', label: 'Winter 2026/2027' },
  createdAt: '2026-11-09T10:00:00Z',
  decidedAt: null,
  ...overrides,
});
const listOf = (items, meta) => ({
  items,
  meta: meta ?? { page: 1, limit: 20, total: items.length, pages: 1 },
});
const lastParams = () => listMandatoryRemovals.mock.calls.at(-1)[0];
const SEARCH = 'Search by student ID, course code, or advisor name or GUC email';

const renderAt = (url = '/mandatory-removals') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/mandatory-removals" element={<MandatoryRemovalsPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  listMandatoryRemovals.mockResolvedValue(listOf([item()]));
});

describe('REQ-065 list of removal requests', () => {
  it('shows each request with its student, course, reason, advisor, status and date', async () => {
    renderAt();
    expect(await screen.findByText('Ahmed Hassan (64-10001)')).toBeTruthy();
    expect(screen.getByText('CSEN 301 - Operating Systems')).toBeTruthy();
    expect(screen.getByText('Makeup eligibility')).toBeTruthy();
    expect(screen.getByText('Hana Adel')).toBeTruthy();
    expect(screen.getByText('9 Nov 2026')).toBeTruthy();
    for (const header of ['Student', 'Course', 'Reason', 'Advisor', 'Status', 'Submitted']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeTruthy();
    }
    expect(lastParams()).toEqual({ page: 1 });
  });

  it("shows the request's term and the advisor's GUC email", async () => {
    renderAt();
    expect(await screen.findByText('Winter 2026/2027')).toBeTruthy();
    expect(screen.getByText('advisor1@guc.edu.eg')).toBeTruthy();
  });

  it('shows the course code alone when the course has no name', async () => {
    listMandatoryRemovals.mockResolvedValue(listOf([item({ courseName: null })]));
    renderAt();
    expect(await screen.findByText('CSEN 301')).toBeTruthy();
  });

  it('says so when there are no requests yet', async () => {
    listMandatoryRemovals.mockResolvedValue(listOf([]));
    renderAt();
    expect(await screen.findByText('No removal requests')).toBeTruthy();
  });

  it('shows the server error and loads again on Try again', async () => {
    const user = userEvent.setup();
    listMandatoryRemovals.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    renderAt();
    expect(await screen.findByText('Server down')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ahmed Hassan (64-10001)')).toBeTruthy();
    expect(listMandatoryRemovals).toHaveBeenCalledTimes(2);
  });

  it('asks for the next page when it is chosen', async () => {
    const user = userEvent.setup();
    listMandatoryRemovals.mockResolvedValue(listOf([item()], { page: 1, limit: 20, total: 45, pages: 3 }));
    renderAt();
    await screen.findByText('Ahmed Hassan (64-10001)');
    await user.click(screen.getByRole('button', { name: 'Go to page 2' }));
    await waitFor(() => expect(lastParams()).toEqual({ page: 2 }));
  });
});

describe('REQ-066 search', () => {
  it('sends the trimmed search text once the typing stops', async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByText('Ahmed Hassan (64-10001)');
    await user.type(screen.getByRole('textbox', { name: SEARCH }), ' csen 301 ');
    await waitFor(() => expect(lastParams()).toEqual({ page: 1, q: 'csen 301' }));
  });

  it('starts from the search in the address', async () => {
    renderAt('/mandatory-removals?q=hana');
    await screen.findByText('Ahmed Hassan (64-10001)');
    expect(lastParams()).toEqual({ page: 1, q: 'hana' });
    expect(screen.getByRole('textbox', { name: SEARCH }).value).toBe('hana');
  });

  it('says that nothing matches when a search finds no request', async () => {
    listMandatoryRemovals.mockResolvedValue(listOf([]));
    renderAt('/mandatory-removals?q=nobody');
    expect(await screen.findByText('No requests match these filters')).toBeTruthy();
  });
});

describe('REQ-067 filters', () => {
  it('lists the advisors by name and filters by the one chosen', async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByText('Ahmed Hassan (64-10001)');
    await user.click(screen.getByRole('combobox', { name: 'Advisor' }));
    const names = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(names).toEqual(['All', 'Hana Adel', 'Salma Nabil']);
    await user.click(screen.getByRole('option', { name: 'Salma Nabil' }));
    await waitFor(() => expect(lastParams()).toEqual({ page: 1, advisorId: 'a2' }));
  });

  it('filters by request status', async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByText('Ahmed Hassan (64-10001)');
    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      'All',
      'Pending',
      'Approved',
      'Rejected',
    ]);
    await user.click(screen.getByRole('option', { name: 'Rejected' }));
    await waitFor(() => expect(lastParams()).toEqual({ page: 1, status: 'rejected' }));
  });

  it('filters by the day the request was submitted', async () => {
    renderAt();
    await screen.findByText('Ahmed Hassan (64-10001)');
    fireEvent.change(screen.getByLabelText('Submitted from'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(lastParams()).toEqual({ page: 1, dateFrom: '2026-11-01' }));
    fireEvent.change(screen.getByLabelText('Submitted to'), { target: { value: '2026-11-03' } });
    await waitFor(() => expect(lastParams()).toEqual({ page: 1, dateFrom: '2026-11-01', dateTo: '2026-11-03' }));
  });

  it('does not ask the server when the end date is before the start date', async () => {
    renderAt('/mandatory-removals?from=2026-11-05&to=2026-11-01');
    expect(await screen.findByText(/end date is before the start date/)).toBeTruthy();
    expect(await screen.findByText('No requests match these filters')).toBeTruthy();
    expect(listMandatoryRemovals).not.toHaveBeenCalled();
  });

  it('combines search and every filter, and keeps them in the address', async () => {
    renderAt('/mandatory-removals?q=ana&advisor=a2&status=approved&from=2026-11-01&to=2026-11-03&page=2');
    await screen.findByText('Ahmed Hassan (64-10001)');
    expect(lastParams()).toEqual({
      page: 2,
      q: 'ana',
      advisorId: 'a2',
      status: 'approved',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-03',
    });
    expect(screen.getByLabelText('Submitted from').value).toBe('2026-11-01');
    expect(screen.getByLabelText('Submitted to').value).toBe('2026-11-03');
  });

  it('goes back to the first page when a filter changes', async () => {
    const user = userEvent.setup();
    renderAt('/mandatory-removals?page=2');
    await screen.findByText('Ahmed Hassan (64-10001)');
    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'Pending' }));
    await waitFor(() => expect(lastParams()).toEqual({ page: 1, status: 'pending' }));
  });

  it('clears the search, the filters and the dates with Clear filters', async () => {
    const user = userEvent.setup();
    renderAt('/mandatory-removals?q=ana&status=pending&from=2026-11-01');
    await screen.findByText('Ahmed Hassan (64-10001)');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(lastParams()).toEqual({ page: 1 }));
    expect(screen.getByRole('textbox', { name: SEARCH }).value).toBe('');
    expect(screen.getByLabelText('Submitted from').value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('says that nothing matches when the filters find no request', async () => {
    listMandatoryRemovals.mockResolvedValue(listOf([]));
    renderAt('/mandatory-removals?status=approved');
    expect(await screen.findByText('No requests match these filters')).toBeTruthy();
  });
});

describe('the page in the app', () => {
  it('is a page and a menu item for the Coordinator only', () => {
    expect(routes.map((route) => [route.path, route.roles])).toEqual([
      ['/mandatory-removals', ['coordinator']],
      ['/mandatory-removals/:id', ['coordinator']],
    ]);
    expect(navItems.map((nav) => [nav.path, nav.roles, nav.group, nav.tabGroup])).toEqual([
      ['/mandatory-removals', ['coordinator'], 'Requests', 'requests'],
    ]);
    // the menu item and the page title use the same name
    expect(navItems[0].label).toBe('Mandatory course removals');
  });
});
