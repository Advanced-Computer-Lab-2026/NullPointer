import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MyGraduationPlanPage from '../src/pages/myGraduationPlan/MyGraduationPlanPage';
import { getMyGraduationPlan } from '../src/api/myGraduationPlan';

vi.mock('../src/api/myGraduationPlan', () => ({ getMyGraduationPlan: vi.fn() }));
vi.mock('../src/api/http', () => ({ getErrorMessage: (err) => err.message }));

const plan = {
  id: 'p1',
  advisor: 'Dr Omar',
  submittedAt: '2026-11-09T12:00:00Z',
  acceptedAt: '2026-11-10T12:00:00Z',
  acceptedBy: 'Karim Coordinator',
  note: 'Looks complete',
  exitExamCourse: 'CSEN 604',
  terms: [
    { order: 1, season: 'Spring', semester: 10, courseCodes: ['CSEN 1001', 'CSEN 1002'], creditHours: 8 },
    { order: 2, season: 'Summer', semester: 10, courseCodes: ['CSEN 1003'], creditHours: 4 },
  ],
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <MyGraduationPlanPage />
    </MemoryRouter>,
  );

beforeEach(() => vi.clearAllMocks());

describe('MyGraduationPlanPage', () => {
  it('shows the loading state while the plan loads', () => {
    getMyGraduationPlan.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });

  it('shows the accepted plan with its status, dates and the Coordinator’s note', async () => {
    getMyGraduationPlan.mockResolvedValue(plan);
    renderPage();
    expect(await screen.findByText('Dr Omar')).toBeTruthy();
    expect(screen.getByText('Accepted')).toBeTruthy();
    expect(screen.getByText('Karim Coordinator')).toBeTruthy();
    expect(screen.getByText('10 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Looks complete')).toBeTruthy();
    expect(screen.getByText('CSEN 604')).toBeTruthy();
  });

  it('shows the planned terms as a table with their courses and hours', async () => {
    getMyGraduationPlan.mockResolvedValue(plan);
    renderPage();
    expect(await screen.findByRole('columnheader', { name: 'Term' })).toBeTruthy();
    expect(screen.getByText('Spring semester 10')).toBeTruthy();
    expect(screen.getByText('CSEN 1001, CSEN 1002')).toBeTruthy();
    expect(screen.getByText('8 hours')).toBeTruthy();
    expect(screen.getByText('Summer semester 10')).toBeTruthy();
    expect(screen.getByText('CSEN 1003')).toBeTruthy();
  });

  it('shows an empty state when the plan has no terms', async () => {
    getMyGraduationPlan.mockResolvedValue({ ...plan, terms: [] });
    renderPage();
    expect(await screen.findByText('No terms in this plan')).toBeTruthy();
  });

  it('shows the empty state while no plan is accepted', async () => {
    getMyGraduationPlan.mockResolvedValue(null);
    renderPage();
    expect(await screen.findByText('No accepted graduation plan yet')).toBeTruthy();
    expect(screen.getByText('Your graduation plan appears here after the Coordinator accepts it.')).toBeTruthy();
  });

  it('shows the error message with a retry that loads again', async () => {
    getMyGraduationPlan.mockRejectedValueOnce(new Error('Server is down')).mockResolvedValueOnce(plan);
    renderPage();
    expect(await screen.findByText('Server is down')).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    expect(await screen.findByText('Dr Omar')).toBeTruthy();
    expect(getMyGraduationPlan).toHaveBeenCalledTimes(2);
  });
});
