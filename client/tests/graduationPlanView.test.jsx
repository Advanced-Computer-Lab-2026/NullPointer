import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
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
  openCreate,
  openUpdate,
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
  getRejectedExitExam: vi.fn(),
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

  it('shows the saved plan with its status, and each term with its courses and credit hours', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(
      screen.getByText('This is the plan that is saved. Only you can see this draft.'),
    ).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy(); // the status chip
    // Term 1 holds CSEN 801 and Term 2 holds CSEN 802: code, name and credit hours of each.
    const term1 = screen.getByRole('article', { name: 'Term 1' });
    expect(within(term1).getByText('CSEN 801')).toBeTruthy();
    expect(within(term1).getByText('Machine Learning')).toBeTruthy();
    expect(within(term1).getByText('1 course · 6 credit hours')).toBeTruthy();
    const term2 = screen.getByRole('article', { name: 'Term 2' });
    expect(within(term2).getByText('CSEN 802')).toBeTruthy();
    expect(within(term2).getByText('Computer Vision')).toBeTruthy();
    expect(within(term2).getByText('1 course · 6 credit hours')).toBeTruthy();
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

  it('says when the draft was last saved, and fills in its terms once "Update plan" opens the panel', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Draft plan found')).toBeTruthy();
    expect(screen.getByText(/last saved 5 Nov 2026/)).toBeTruthy();
    await openUpdate();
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
    await openCreate();
    expect(chosenTerm('CSEN 801')).toBe('Not assigned');
  });

  describe('the exit exam in the draft', () => {
    const EXIT_EXAM = { _id: 'x1', courseCode: 'CSEN 803', reason: 'Failed once', decidedAt: null };

    it('shows the covered course when the draft is linked to the exit exam', async () => {
      getApprovedExitExam.mockResolvedValue(EXIT_EXAM);
      getDraftGraduationPlan.mockResolvedValue({ ...SAVED, exitExamRequest: 'x1' });
      renderPage();
      await loadCourses();

      expect(screen.getByText('CSEN 803 is covered by the approved exit exam')).toBeTruthy();
    });

    it('shows nothing about the exit exam when the course was left "Not assigned" (the draft is not linked)', async () => {
      getApprovedExitExam.mockResolvedValue(EXIT_EXAM);
      getDraftGraduationPlan.mockResolvedValue({ ...SAVED, exitExamRequest: null });
      renderPage();
      await loadCourses();

      expect(screen.queryByText(/is covered by the approved exit exam/)).toBeNull();
    });

    it('shows nothing when the draft is linked to a different exit exam than the approved one', async () => {
      getApprovedExitExam.mockResolvedValue(EXIT_EXAM);
      getDraftGraduationPlan.mockResolvedValue({ ...SAVED, exitExamRequest: 'other' });
      renderPage();
      await loadCourses();

      expect(screen.queryByText(/is covered by the approved exit exam/)).toBeNull();
    });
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
