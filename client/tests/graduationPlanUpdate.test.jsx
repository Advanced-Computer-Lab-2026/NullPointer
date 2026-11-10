import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { getAcademicHistory } from '../src/api/academicHistory';
import {
  createGraduationPlan,
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
  updateGraduationPlan,
} from '../src/api/graduationPlans';
import {
  HISTORY,
  PLAN_TERMS,
  SAVED,
  assign,
  chosenTerm,
  loadCourses,
  renderPage,
  serverError,
} from './helpers/graduationPlanPage';

// REQ-104: the advisor updates a draft saved earlier. The plan page opens it filled in, "Update plan" saves the changes,
// and nothing is saved when nothing is new. The rules are checked by the server and tested in
// server/tests/graduation-plan-update.test.js.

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
  getDraftGraduationPlan.mockResolvedValue(SAVED);
});

describe('opening a saved draft', () => {
  it('says the draft was found and fills in its terms', async () => {
    renderPage();
    await loadCourses();

    expect(screen.getByText('Draft plan found')).toBeTruthy();
    expect(screen.getByText('Update graduation plan')).toBeTruthy();
    expect(chosenTerm('CSEN 801')).toBe('Winter 9');
    expect(chosenTerm('CSEN 802')).toBe('Spring 10');
    expect(chosenTerm('CSEN 803')).toBe('Not assigned');
  });

  it('has an "Update plan" button, and neither "Create plan" nor "Save changes"', async () => {
    renderPage();
    await loadCourses();

    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('shows the credit hours of the saved terms against their limits', async () => {
    renderPage();
    await loadCourses();

    expect(screen.getAllByText('6 of 24 credit hours')).toHaveLength(2); // Winter 9 and Spring 10
    expect(screen.getByText('0 of 10 credit hours')).toBeTruthy(); // Summer 8
  });

  it('warns about a saved course that is not remaining any more or sits in a term that has passed', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      ...SAVED,
      terms: [
        {
          order: 1,
          season: 'Winter',
          semester: 9,
          courseCodes: ['CSEN 801', 'CSEN 555'],
          creditHours: 12,
        },
        { order: 2, season: 'Spring', semester: 4, courseCodes: ['CSEN 802'], creditHours: 6 },
      ],
    });
    renderPage();
    await loadCourses();

    expect(screen.getByText('Some saved courses need a new term')).toBeTruthy();
    expect(screen.getByText(/CSEN 555, CSEN 802 are in the saved plan/)).toBeTruthy();
    // The courses that can still be placed keep their term; the others start unassigned.
    expect(chosenTerm('CSEN 801')).toBe('Winter 9');
    expect(chosenTerm('CSEN 802')).toBe('Not assigned');
  });
});

describe('Update plan', () => {
  it('saves the changes to the draft with its id, not by creating a second plan', async () => {
    updateGraduationPlan.mockResolvedValue({
      changed: true,
      plan: {
        ...SAVED,
        terms: [
          {
            order: 1,
            season: 'Winter',
            semester: 9,
            courseCodes: ['CSEN 801', 'CSEN 803'],
            creditHours: 10,
          },
          { order: 2, season: 'Spring', semester: 10, courseCodes: ['CSEN 802'], creditHours: 6 },
        ],
      },
    });
    renderPage();
    await loadCourses();
    assign('CSEN 803', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Update plan' }));

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith('p1', [
        { season: 'Winter', semester: 9, courseCodes: ['CSEN 801', 'CSEN 803'] },
        { season: 'Spring', semester: 10, courseCodes: ['CSEN 802'] },
      ]),
    );
    expect(createGraduationPlan).not.toHaveBeenCalled();
    expect(await screen.findByText('Graduation plan updated')).toBeTruthy();
    // The saved plan below shows the new terms.
    expect(await screen.findByText('CSEN 801, CSEN 803')).toBeTruthy();
  });

  it('says nothing was saved when nothing is new, and leaves the plan as it was', async () => {
    updateGraduationPlan.mockResolvedValue({ changed: false, plan: SAVED });
    renderPage();
    await loadCourses();
    fireEvent.click(screen.getByRole('button', { name: 'Update plan' }));

    expect(
      await screen.findByText(
        'Nothing to update: the plan already has these courses in these terms',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Graduation plan updated')).toBeNull();
    expect(screen.getByText('Draft plan')).toBeTruthy();
  });

  it('can save with courses left unassigned, even with none at all', async () => {
    updateGraduationPlan.mockResolvedValue({ changed: true, plan: { ...SAVED, terms: [] } });
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Not assigned');
    assign('CSEN 802', 'Not assigned');
    fireEvent.click(screen.getByRole('button', { name: 'Update plan' }));

    await waitFor(() => expect(updateGraduationPlan).toHaveBeenCalledWith('p1', []));
    expect(await screen.findByText('No terms in this plan yet')).toBeTruthy();
  });

  it('shows the problems when the server refuses the changes, and keeps the choices and the old plan', async () => {
    updateGraduationPlan.mockRejectedValue(
      serverError('Cannot save the plan: CSEN 802 must come after its prerequisite CSEN 801'),
    );
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Spring 10');
    fireEvent.click(screen.getByRole('button', { name: 'Update plan' }));

    expect(
      await screen.findByText('CSEN 802 must come after its prerequisite CSEN 801'),
    ).toBeTruthy();
    expect(chosenTerm('CSEN 801')).toBe('Spring 10');
    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(screen.queryByText('Graduation plan updated')).toBeNull();
  });

  it('shows the message when the plan was submitted in the meantime', async () => {
    updateGraduationPlan.mockRejectedValue(
      serverError('A submitted plan can no longer be updated', 409),
    );
    renderPage();
    await loadCourses();
    assign('CSEN 803', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Update plan' }));

    expect(
      (await screen.findAllByText('A submitted plan can no longer be updated')).length,
    ).toBeGreaterThan(0);
  });

  it('can be updated again right after the plan was created', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    createGraduationPlan.mockResolvedValue({
      ...SAVED,
      terms: [
        { order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 },
      ],
    });
    updateGraduationPlan.mockResolvedValue({ changed: true, plan: SAVED });
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(await screen.findByRole('button', { name: 'Update plan' })).toBeTruthy();
    assign('CSEN 802', 'Spring 10');
    fireEvent.click(screen.getByRole('button', { name: 'Update plan' }));

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith('p1', [
        { season: 'Winter', semester: 9, courseCodes: ['CSEN 801'] },
        { season: 'Spring', semester: 10, courseCodes: ['CSEN 802'] },
      ]),
    );
    expect(createGraduationPlan).toHaveBeenCalledTimes(1);
  });
});
