import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GraduationReviewsPage from '../src/pages/graduationReviews/GraduationReviewsPage';
import GraduationReviewDetailsPage from '../src/pages/graduationReviews/GraduationReviewDetailsPage';
import { getGraduationReview, getGraduationReviews } from '../src/api/graduationReviews';
import useAuth from '../src/hooks/useAuth';

vi.mock('../src/api/graduationReviews', () => ({
  getGraduationReviews: vi.fn(),
  getGraduationReview: vi.fn(),
}));
vi.mock('../src/api/http', () => ({ getErrorMessage: (err) => err.message }));
vi.mock('../src/hooks/useAuth', () => ({ default: vi.fn() }));

const plan = {
  _id: 'p1',
  status: 'submitted',
  submittedAt: '2026-11-09T10:00:00Z',
  updatedAt: '2026-11-10T10:00:00Z',
  terms: [{ order: 1 }, { order: 2 }],
  student: { studentId: '67-10001', user: { fullName: 'Sara Ali' } },
  advisor: { fullName: 'Dr Omar' },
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
