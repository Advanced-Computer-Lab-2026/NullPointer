import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { getAcademicHistory } from '../src/api/academicHistory';
import {
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
} from '../src/api/graduationPlans';
import {
  HISTORY,
  PLAN_TERMS,
  SAVED,
  chosenTerm,
  loadCourses,
  renderPage,
  serverError,
} from './helpers/graduationPlanPage';

// REQ-106: a draft plan is private. The page asks the server for the draft of the logged-in advisor only; the server
// answers null when another advisor created it, so that advisor sees a new-plan page. The server rules are tested in
// server/tests/graduation-plans.routes.test.js.

vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({
  createGraduationPlan: vi.fn(),
  updateGraduationPlan: vi.fn(),
  getApprovedExitExam: vi.fn(),
  getDraftGraduationPlan: vi.fn(),
  getPlanTerms: vi.fn(),
}));
vi.mock('../src/api/graduationPlanDelete', () => ({ deleteGraduationPlan: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  getAcademicHistory.mockResolvedValue(HISTORY);
  getPlanTerms.mockResolvedValue(PLAN_TERMS);
  getApprovedExitExam.mockResolvedValue(null);
  getDraftGraduationPlan.mockResolvedValue(null);
});

describe('the saved draft of the advisor', () => {
  it('looks the draft up for the student that was typed', async () => {
    renderPage();
    await loadCourses('64-10003');

    expect(getDraftGraduationPlan).toHaveBeenCalledTimes(1);
    expect(getDraftGraduationPlan).toHaveBeenCalledWith('64-10003');
  });

  it('shows the saved plan with its status, the number of terms, courses and credit hours', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(screen.getByText('This is the plan that is saved. Only you can see this draft.')).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy(); // the status chip
    // 2 terms, 2 courses and 12 credit hours.
    expect(screen.getByText('Terms')).toBeTruthy();
    expect(screen.getByText('Courses')).toBeTruthy();
    expect(screen.getAllByText('2')).toHaveLength(2);
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('lists the terms of the saved plan with their semester and courses', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Term 1')).toBeTruthy();
    expect(screen.getByText('Term 2')).toBeTruthy();
    expect(screen.getAllByText('Winter 9').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Spring 10').length).toBeGreaterThan(0);
  });

  it('says when the draft was last saved and that its terms are filled in', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Draft plan found')).toBeTruthy();
    expect(screen.getByText(/last saved 5 Nov 2026/)).toBeTruthy();
    expect(chosenTerm('CSEN 801')).toBe('Winter 9');
  });

  it('shows no draft section when the server has no draft for this advisor (for example one of another advisor)', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    renderPage();
    await loadCourses();

    expect(screen.queryByText('Draft plan')).toBeNull();
    expect(screen.queryByText('Draft plan found')).toBeNull();
    expect(screen.getByText('New graduation plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create plan' })).toBeTruthy();
    expect(chosenTerm('CSEN 801')).toBe('Not assigned');
  });

  it('forgets the draft when the student ID is changed', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-2' } });

    expect(screen.queryByText('Draft plan found')).toBeNull();
    expect(screen.queryByText('Draft plan')).toBeNull();
    expect(screen.getByText('New graduation plan')).toBeTruthy();
  });

  it('asks again for the draft each time a student is opened', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses('64-10001');

    getDraftGraduationPlan.mockResolvedValue(null);
    await loadCourses('64-10002');

    expect(getDraftGraduationPlan).toHaveBeenNthCalledWith(1, '64-10001');
    expect(getDraftGraduationPlan).toHaveBeenNthCalledWith(2, '64-10002');
    expect(screen.queryByText('Draft plan')).toBeNull();
    expect(screen.getByText('New graduation plan')).toBeTruthy();
  });

  it('shows the error and no plan when the draft cannot be read', async () => {
    getDraftGraduationPlan.mockRejectedValue(serverError('Student not found', 404));
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-99999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Student not found')).toBeTruthy();
    expect(screen.queryByText('Draft plan')).toBeNull();
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
  });
});
