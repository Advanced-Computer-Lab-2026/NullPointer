import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GraduationReviewsPage from '../src/pages/graduationReviews/GraduationReviewsPage';
import { getGraduationReviews } from '../src/api/graduationReviews';

vi.mock('../src/api/graduationReviews', () => ({ getGraduationReviews: vi.fn(), getGraduationReview: vi.fn() }));
vi.mock('../src/api/http', () => ({ getErrorMessage: (err) => err.message }));

const plan = {
  _id: 'p1',
  status: 'submitted',
  updatedAt: '2026-11-10T10:00:00Z',
  terms: [{ order: 1 }, { order: 2 }],
  student: { studentId: '67-10001', user: { fullName: 'Sara Ali' } },
  advisor: { fullName: 'Dr Omar' },
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <GraduationReviewsPage />
    </MemoryRouter>,
  );

beforeEach(() => vi.clearAllMocks());

describe('GraduationReviewsPage', () => {
  it('lists the submitted plans', async () => {
    getGraduationReviews.mockResolvedValue({ items: [plan], meta: { page: 1, pages: 1, total: 1, limit: 20 } });
    renderPage();
    expect(await screen.findByText('Sara Ali')).toBeTruthy();
    expect(screen.getByText('67-10001')).toBeTruthy();
    expect(screen.getByText('Dr Omar')).toBeTruthy();
  });

  it('offers no Draft filter', async () => {
    getGraduationReviews.mockResolvedValue({ items: [plan], meta: { page: 1, pages: 1, total: 1, limit: 20 } });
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