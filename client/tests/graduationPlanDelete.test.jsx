import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { getAcademicHistory } from '../src/api/academicHistory';
import {
  createGraduationPlan,
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
  updateGraduationPlan,
} from '../src/api/graduationPlans';
import { deleteGraduationPlan } from '../src/api/graduationPlanDelete';
import {
  HISTORY,
  PLAN_TERMS,
  SAVED,
  assign,
  chosenTerm,
  loadCourses,
  openCreate,
  renderPage,
  serverError,
} from './helpers/graduationPlanPage';

// REQ-105: the advisor deletes a draft plan they saved. "Delete draft" is shown only while a saved draft is open, asks
// for a confirmation, and after the delete the page is a new-plan page for the same student. The server rules are tested
// in server/tests/graduation-plan-delete.test.js.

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
  getDraftGraduationPlan.mockResolvedValue(SAVED);
});

const openDialog = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Delete draft' }));
  return screen.findByRole('dialog');
};

describe('the "Delete draft" button', () => {
  it('is hidden when there is no saved draft', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    renderPage();
    await loadCourses();

    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
  });

  it('is hidden before a student is loaded', () => {
    renderPage();
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
  });

  it('is shown when a saved draft is open', async () => {
    renderPage();
    await loadCourses();

    expect(screen.getByRole('button', { name: 'Delete draft' })).toBeTruthy();
  });

  it('appears right after a plan is created', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    createGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();
    await openCreate();
    assign('CSEN 801', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));

    expect(await screen.findByRole('button', { name: 'Delete draft' })).toBeTruthy();
  });
});

describe('the confirmation', () => {
  it('says what will happen, and nothing is deleted yet', async () => {
    renderPage();
    await loadCourses();
    const dialog = await openDialog();

    expect(within(dialog).getByText('Delete this draft plan?')).toBeTruthy();
    expect(
      within(dialog).getByText(
        'This cannot be undone. Are you sure you want to delete this draft?',
      ),
    ).toBeTruthy();
    expect(deleteGraduationPlan).not.toHaveBeenCalled();
  });

  it('Cancel closes it without deleting, and the draft stays open', async () => {
    renderPage();
    await loadCourses();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteGraduationPlan).not.toHaveBeenCalled();
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
  });
});

describe('deleting the draft', () => {
  it('calls the API with the id of the plan and says it was deleted', async () => {
    deleteGraduationPlan.mockResolvedValue({ deleted: true });
    renderPage();
    await loadCourses();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));

    await waitFor(() => expect(deleteGraduationPlan).toHaveBeenCalledWith('p1'));
    expect(await screen.findByText('Draft plan deleted')).toBeTruthy();
  });

  it('returns the page to new-plan mode for the same student, with nothing chosen', async () => {
    deleteGraduationPlan.mockResolvedValue({ deleted: true });
    renderPage();
    await loadCourses();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));

    expect(await screen.findByRole('button', { name: 'Create plan' })).toBeTruthy();
    expect(screen.getByText('New graduation plan')).toBeTruthy();
    expect(screen.queryByText('Update graduation plan')).toBeNull();
    expect(screen.queryByText('Draft plan')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Update plan' })).toBeNull();
    // The same student is still open, the assign panel is closed again, and no course is in a term.
    expect(screen.getByLabelText(/Student ID/).value).toBe('64-10001');
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
    await openCreate();
    expect(chosenTerm('CSEN 801')).toBe('Not assigned');
    expect(chosenTerm('CSEN 802')).toBe('Not assigned');
    expect(screen.getByText(/0 of the 3 that need a term are assigned/)).toBeTruthy();
  });

  it('shows the message of the server when the draft cannot be deleted, and keeps the draft open', async () => {
    deleteGraduationPlan.mockRejectedValue(serverError('A submitted plan cannot be deleted', 409));
    renderPage();
    await loadCourses();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));

    expect(await screen.findByText('A submitted plan cannot be deleted')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(screen.queryByText('Draft plan deleted')).toBeNull();
  });

  it('shows the message when the plan no longer exists', async () => {
    deleteGraduationPlan.mockRejectedValue(serverError('Graduation plan not found', 404));
    renderPage();
    await loadCourses();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));

    expect(await screen.findByText('Graduation plan not found')).toBeTruthy();
  });

  it('does not touch the other save calls', async () => {
    deleteGraduationPlan.mockResolvedValue({ deleted: true });
    renderPage();
    await loadCourses();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));
    await screen.findByText('Draft plan deleted');

    expect(createGraduationPlan).not.toHaveBeenCalled();
    expect(updateGraduationPlan).not.toHaveBeenCalled();
  });
});
