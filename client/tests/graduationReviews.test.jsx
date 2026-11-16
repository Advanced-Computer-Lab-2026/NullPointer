import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import dayjs from 'dayjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GraduationReviewsPage from '../src/pages/graduationReviews/GraduationReviewsPage';
import GraduationReviewDetailsPage from '../src/pages/graduationReviews/GraduationReviewDetailsPage';
import { getGraduationReview, getGraduationReviewAdvisors, getGraduationReviews } from '../src/api/graduationReviews';
import useAuth from '../src/hooks/useAuth';

vi.mock('../src/api/graduationReviews', () => ({ getGraduationReviews: vi.fn(), getGraduationReview: vi.fn(), getGraduationReviewAdvisors: vi.fn() }));
vi.mock('../src/api/http', () => ({ getErrorMessage: (err) => err.message }));
vi.mock('../src/hooks/useAuth', () => ({ default: vi.fn() }));

const plan = {
  _id: 'p1',
  status: 'submitted',
  submittedAt: '2026-11-09T10:00:00Z',
  updatedAt: '2026-11-10T10:00:00Z',
  terms: [{ order: 1 }, { order: 2 }],
  student: { studentId: '67-10001', user: { fullName: 'Sara Ali' } },
  advisor: { fullName: 'Dr Omar', email: 'omar.fathy@guc.edu.eg' },
};

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/graduation-reviews']}>
      <Routes>
        <Route path="/graduation-reviews" element={<GraduationReviewsPage />} />
        <Route path="/graduation-plans/new" element={<p>New plan page</p>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ user: { role: 'coordinator' } });
  getGraduationReviewAdvisors.mockResolvedValue([]);
});

describe('GraduationReviewsPage', () => {
  it('lets an advisor open the page that creates a graduation plan', async () => {
    useAuth.mockReturnValue({ user: { role: 'advisor' } });
    getGraduationReviews.mockResolvedValue({
      items: [plan],
      meta: { page: 1, pages: 1, total: 1, limit: 20 },
    });
    renderPage();
    expect(screen.getByRole('heading', { name: 'Graduation plans' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create graduation plan' }));
    expect(await screen.findByText('New plan page')).toBeTruthy();
  });

  it('shows no create button to the coordinator', async () => {
    getGraduationReviews.mockResolvedValue({
      items: [plan],
      meta: { page: 1, pages: 1, total: 1, limit: 20 },
    });
    renderPage();
    await screen.findByText('Sara Ali');
    expect(screen.queryByRole('button', { name: 'Create graduation plan' })).toBeNull();
  });

  it('lists the submitted plans with their status and submission date', async () => {
    getGraduationReviews.mockResolvedValue({
      items: [plan],
      meta: { page: 1, pages: 1, total: 1, limit: 20 },
    });
    renderPage();
    const row = (await screen.findByText('Sara Ali')).closest('tr');
    expect(within(row).getByText('67-10001')).toBeTruthy();
    expect(within(row).getByText('Dr Omar')).toBeTruthy();
    expect(within(row).getByText('omar.fathy@guc.edu.eg')).toBeTruthy(); // the email under the advisor's name
    expect(within(row).getByText('Submitted')).toBeTruthy();
    expect(within(row).getByText('9 Nov 2026')).toBeTruthy();
  });

  it('offers no Draft filter', async () => {
    getGraduationReviews.mockResolvedValue({
      items: [plan],
      meta: { page: 1, pages: 1, total: 1, limit: 20 },
    });
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.mouseDown(screen.getByLabelText('Status'));
    expect(screen.queryByRole('option', { name: 'Draft' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Submitted' })).toBeTruthy();
  });

  it('shows the error message with a retry button', async () => {
    getGraduationReviews.mockRejectedValue(new Error('Server is down'));
    renderPage();
    expect(await screen.findByText('Server is down')).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });
});

const details = {
  ...plan,
  status: 'accepted',
  responseNote: 'Looks complete',
  terms: [
    {
      order: 1,
      season: 'Spring',
      semester: 10,
      courseCodes: ['CSEN 1001', 'CSEN 1002'],
      creditHours: 8,
    },
    { order: 2, season: 'Summer', semester: 10, courseCodes: ['CSEN 1003'], creditHours: 4 },
  ],
  history: [
    { status: 'submitted', by: { fullName: 'Dr Omar' }, at: '2026-11-09T10:00:00Z', note: '' },
    {
      status: 'accepted',
      by: { fullName: 'Karim Coordinator' },
      at: '2026-11-10T10:00:00Z',
      note: 'Looks complete',
    },
  ],
};

const renderDetails = () =>
  render(
    <MemoryRouter initialEntries={['/graduation-reviews/p1']}>
      <Routes>
        <Route path="/graduation-reviews/:id" element={<GraduationReviewDetailsPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('GraduationReviewDetailsPage', () => {
  it('loads the plan of the id in the address and shows its terms and history', async () => {
    getGraduationReview.mockResolvedValue(details);
    renderDetails();
    expect(await screen.findByText('Graduation plan of Sara Ali')).toBeTruthy();
    expect(getGraduationReview).toHaveBeenCalledWith('p1');
    expect(screen.getByText('Spring 10')).toBeTruthy();
    expect(screen.getByText('CSEN 1001, CSEN 1002')).toBeTruthy();
    // The Coordinator who decided is named in "Decided by" and in the History table.
    expect(screen.getAllByText('Karim Coordinator').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Looks complete').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Accepted').length).toBeGreaterThan(0);
  });

  it('shows the server message with a retry that loads again', async () => {
    getGraduationReview
      .mockRejectedValueOnce(new Error('Graduation plan not found'))
      .mockResolvedValueOnce(details);
    renderDetails();
    expect(await screen.findByText('Graduation plan not found')).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    expect(await screen.findByText('Graduation plan of Sara Ali')).toBeTruthy();
    expect(getGraduationReview).toHaveBeenCalledTimes(2);
  });
});

describe('GraduationReviewsPage filters and search (REQ-111, REQ-112)', () => {
  const lastParams = () => getGraduationReviews.mock.calls.at(-1)[0];
  beforeEach(() => {
    getGraduationReviews.mockResolvedValue({ items: [plan], meta: { page: 1, pages: 1, total: 1, limit: 20 } });
  });

  it('searches by the typed text', async () => {
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.change(screen.getByLabelText('Search by student ID, advisor name or email'), { target: { value: 'omar' } });
    await waitFor(() => expect(lastParams().q).toBe('omar'), { timeout: 2000 });
  });

  it('lets the coordinator filter by advisor', async () => {
    getGraduationReviewAdvisors.mockResolvedValue([{ _id: 'a1', fullName: 'Dr Omar' }]);
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.mouseDown(await screen.findByLabelText('Advisor'));
    fireEvent.click(screen.getByRole('option', { name: 'Dr Omar' }));
    await waitFor(() => expect(lastParams().advisor).toBe('a1'));
  });

  it('does not ask an advisor for the advisor list', async () => {
    useAuth.mockReturnValue({ user: { role: 'advisor' } });
    renderPage();
    await screen.findByText('Sara Ali');
    expect(getGraduationReviewAdvisors).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Advisor')).toBeNull();
    expect(screen.queryByLabelText('Search by student ID, advisor name or email')).toBeNull();
    expect(screen.queryByLabelText('Submitted from')).toBeNull();
    expect(screen.queryByLabelText('Submitted to')).toBeNull();
  });

  it('hides the advisor filter when the advisor list cannot be loaded', async () => {
    getGraduationReviewAdvisors.mockRejectedValue(new Error('Forbidden'));
    renderPage();
    await screen.findByText('Sara Ali');
    expect(screen.queryByLabelText('Advisor')).toBeNull();
  });

  it('filters by a submission date range covering the whole first and last day', async () => {
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.change(screen.getByLabelText('Submitted from'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Submitted to'), { target: { value: '2026-10-31' } });
    await waitFor(() => expect(lastParams().submittedTo).toBeDefined());
    expect(lastParams().submittedFrom).toBe(dayjs('2026-10-01').startOf('day').toISOString());
    expect(lastParams().submittedTo).toBe(dayjs('2026-10-31').endOf('day').toISOString());
  });

  it('warns about an end date before the start date and does not load', async () => {
    renderPage();
    await screen.findByText('Sara Ali');
    const calls = getGraduationReviews.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Submitted to'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(getGraduationReviews.mock.calls.length).toBe(calls + 1));
    fireEvent.change(screen.getByLabelText('Submitted from'), { target: { value: '2026-10-31' } });
    expect(await screen.findByText(/The end date is before the start date/)).toBeTruthy();
    expect(getGraduationReviews.mock.calls.length).toBe(calls + 1);
    expect(screen.queryByText('Sara Ali')).toBeNull();
  });

  it('keeps the newest answer when an older request finishes last', async () => {
    let finishOld;
    getGraduationReviews
      .mockResolvedValueOnce({ items: [plan], meta: { page: 1, pages: 1, total: 1, limit: 20 } })
      .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
      .mockResolvedValueOnce({ items: [], meta: { page: 1, pages: 0, total: 0, limit: 20 } });
    renderPage();
    await screen.findByText('Sara Ali');
    fireEvent.change(screen.getByLabelText('Submitted from'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Submitted from'), { target: { value: '2026-10-02' } });
    expect(await screen.findByText('No graduation plans')).toBeTruthy();
    finishOld({ items: [plan], meta: { page: 1, pages: 1, total: 1, limit: 20 } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Sara Ali')).toBeNull();
  });
});