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
import {
  HISTORY,
  PLAN_TERMS,
  SAVED,
  assign,
  chosenTerm,
  loadCourses,
  openCreate,
  openUpdate,
  panelCancel,
  renderPage,
  serverError,
} from './helpers/graduationPlanPage';

// REQ-104: the advisor updates a draft saved earlier. The plan page shows only "Update plan" at first; pressing it opens
// the assign panel with the saved choices, and "Save changes" saves them. Nothing is saved when nothing is new. The rules
// are checked by the server and tested in server/tests/graduation-plan-update.test.js.

vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({
  createGraduationPlan: vi.fn(),
  updateGraduationPlan: vi.fn(),
  getApprovedExitExam: vi.fn(),
  getDraftGraduationPlan: vi.fn(),
  getPlanTerms: vi.fn(),
}));
vi.mock('../src/api/graduationPlanDelete', () => ({ deleteGraduationPlan: vi.fn() }));

const EXIT_EXAM = {
  _id: 'x1',
  courseCode: 'CSEN 803',
  reason: 'Failed the course once',
  decidedAt: '2026-10-14T12:00:00.000Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  getAcademicHistory.mockResolvedValue(HISTORY);
  getPlanTerms.mockResolvedValue(PLAN_TERMS);
  getApprovedExitExam.mockResolvedValue(null);
  getDraftGraduationPlan.mockResolvedValue(SAVED);
});

const saveChanges = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

describe('opening a saved draft', () => {
  it('says the draft was found, and the assign panel stays closed until "Update plan" is pressed', async () => {
    renderPage();
    await loadCourses();

    expect(screen.getByText('Draft plan found')).toBeTruthy();
    expect(
      screen.getByText('Press Update plan to change its terms.', { exact: false }),
    ).toBeTruthy();
    expect(screen.getByText('Update graduation plan')).toBeTruthy();
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Term for CSEN 801' })).toBeNull();
  });

  it('has an "Update plan" button in the page header, and no Create plan, Save changes or extra Cancel yet', async () => {
    renderPage();
    await loadCourses();

    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
  });

  it('pressing "Update plan" only opens the panel: it fills in the saved terms and saves nothing', async () => {
    renderPage();
    await loadCourses();
    await openUpdate();

    expect(screen.getByText('Assign the remaining courses')).toBeTruthy();
    expect(chosenTerm('CSEN 801')).toBe('Winter 9');
    expect(chosenTerm('CSEN 802')).toBe('Spring 10');
    expect(chosenTerm('CSEN 803')).toBe('Not assigned');
    expect(updateGraduationPlan).not.toHaveBeenCalled();
    expect(screen.queryByText(/Nothing to update/)).toBeNull();
  });

  it('after "Update plan" the buttons are in the assign card, and the main button reads "Save changes"', async () => {
    renderPage();
    await loadCourses();
    await openUpdate();

    expect(screen.queryByRole('button', { name: 'Update plan' })).toBeNull();
    const card = screen
      .getByRole('heading', { name: 'Assign the remaining courses' })
      .closest('.MuiCard-root');
    expect(within(card).getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('shows the credit hours of the saved terms against their limits once the panel is open', async () => {
    renderPage();
    await loadCourses();
    await openUpdate();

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

    await openUpdate();
    // The courses that can still be placed keep their term; the others start unassigned.
    expect(chosenTerm('CSEN 801')).toBe('Winter 9');
    expect(chosenTerm('CSEN 802')).toBe('Not assigned');
  });
});

describe('Cancel while updating', () => {
  it('closes the panel and puts the choices back to what was saved, without saving', async () => {
    renderPage();
    await loadCourses();
    await openUpdate();
    assign('CSEN 803', 'Winter 9');
    expect(chosenTerm('CSEN 803')).toBe('Winter 9');

    fireEvent.click(panelCancel());

    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(updateGraduationPlan).not.toHaveBeenCalled();

    await openUpdate();
    expect(chosenTerm('CSEN 803')).toBe('Not assigned');
  });
});

describe('Save changes', () => {
  it('saves the changes to the draft with its id, not by creating a second plan, and closes the panel', async () => {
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
    await openUpdate();
    assign('CSEN 803', 'Winter 9');
    saveChanges();

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith(
        'p1',
        [
          { season: 'Winter', semester: 9, courseCodes: ['CSEN 801', 'CSEN 803'] },
          { season: 'Spring', semester: 10, courseCodes: ['CSEN 802'] },
        ],
        false,
      ),
    );
    expect(createGraduationPlan).not.toHaveBeenCalled();
    expect(await screen.findByText('Graduation plan updated')).toBeTruthy();
    // The saved plan below shows the new terms, and the panel is closed again.
    expect(await screen.findByText('CSEN 801, CSEN 803')).toBeTruthy();
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
  });

  it('says nothing was saved when nothing is new, and leaves the plan as it was', async () => {
    updateGraduationPlan.mockResolvedValue({ changed: false, plan: SAVED });
    renderPage();
    await loadCourses();
    await openUpdate();
    saveChanges();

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
    await openUpdate();
    assign('CSEN 801', 'Not assigned');
    assign('CSEN 802', 'Not assigned');
    saveChanges();

    await waitFor(() => expect(updateGraduationPlan).toHaveBeenCalledWith('p1', [], false));
    expect(await screen.findByText('No terms in this plan yet')).toBeTruthy();
  });

  it('shows the problems when the server refuses the changes, and keeps the choices and the old plan', async () => {
    updateGraduationPlan.mockRejectedValue(
      serverError('Cannot save the plan: CSEN 802 must come after its prerequisite CSEN 801'),
    );
    renderPage();
    await loadCourses();
    await openUpdate();
    assign('CSEN 801', 'Spring 10');
    saveChanges();

    expect(
      await screen.findByText('CSEN 802 must come after its prerequisite CSEN 801'),
    ).toBeTruthy();
    expect(chosenTerm('CSEN 801')).toBe('Spring 10');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.queryByText('Graduation plan updated')).toBeNull();
  });

  it('shows the message when the plan was submitted in the meantime', async () => {
    updateGraduationPlan.mockRejectedValue(
      serverError('A submitted plan can no longer be updated', 409),
    );
    renderPage();
    await loadCourses();
    await openUpdate();
    assign('CSEN 803', 'Winter 9');
    saveChanges();

    expect(
      (await screen.findAllByText('A submitted plan can no longer be updated')).length,
    ).toBeGreaterThan(0);
  });

  it('can be updated right after the plan was created', async () => {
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
    await openCreate();
    assign('CSEN 801', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));

    // After creating, the page is an update page: "Update plan" first, the panel opens when it is pressed.
    expect(await screen.findByRole('button', { name: 'Update plan' })).toBeTruthy();
    await openUpdate();
    assign('CSEN 802', 'Spring 10');
    saveChanges();

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith(
        'p1',
        [
          { season: 'Winter', semester: 9, courseCodes: ['CSEN 801'] },
          { season: 'Spring', semester: 10, courseCodes: ['CSEN 802'] },
        ],
        false,
      ),
    );
    expect(createGraduationPlan).toHaveBeenCalledTimes(1);
  });
});

describe('the exit exam of a saved draft', () => {
  // The draft is linked to the approved exit exam: the advisor marked CSEN 803 as covered.
  const LINKED = { ...SAVED, exitExamRequest: 'x1' };

  beforeEach(() => {
    getApprovedExitExam.mockResolvedValue(EXIT_EXAM);
  });

  it('shows the exit exam in the draft: "2 + 1 exit exam" courses and the covered course', async () => {
    getDraftGraduationPlan.mockResolvedValue(LINKED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('2 + 1 exit exam')).toBeTruthy();
    expect(screen.getByText('CSEN 803 is covered by the approved exit exam')).toBeTruthy();
  });

  it('shows nothing about the exit exam in a draft that is not linked to it', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();

    expect(screen.queryByText(/\+ 1 exit exam/)).toBeNull();
    expect(screen.queryByText(/is covered by the approved exit exam/)).toBeNull();
  });

  it('opens with the covered course marked as "Covered by exit exam"', async () => {
    getDraftGraduationPlan.mockResolvedValue(LINKED);
    renderPage();
    await loadCourses();
    await openUpdate();

    expect(chosenTerm('CSEN 803')).toBe('Covered by exit exam');
  });

  it('keeps the marker when saving, and sends coveredByExitExam true', async () => {
    getDraftGraduationPlan.mockResolvedValue(LINKED);
    updateGraduationPlan.mockResolvedValue({ changed: false, plan: LINKED });
    renderPage();
    await loadCourses();
    await openUpdate();
    saveChanges();

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith(
        'p1',
        [
          { season: 'Winter', semester: 9, courseCodes: ['CSEN 801'] },
          { season: 'Spring', semester: 10, courseCodes: ['CSEN 802'] },
        ],
        true,
      ),
    );
  });

  it('marking the course as covered on a draft that was not linked sends true, and the draft then shows it', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    updateGraduationPlan.mockResolvedValue({ changed: true, plan: LINKED });
    renderPage();
    await loadCourses();
    await openUpdate();
    assign('CSEN 803', 'Covered by exit exam');
    saveChanges();

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith('p1', expect.any(Array), true),
    );
    expect(await screen.findByText('2 + 1 exit exam')).toBeTruthy();
  });

  it('un-marking the course sends false', async () => {
    getDraftGraduationPlan.mockResolvedValue(LINKED);
    updateGraduationPlan.mockResolvedValue({ changed: true, plan: SAVED });
    renderPage();
    await loadCourses();
    await openUpdate();
    assign('CSEN 803', 'Not assigned');
    saveChanges();

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith('p1', expect.any(Array), false),
    );
    await waitFor(() => expect(screen.queryByText('2 + 1 exit exam')).toBeNull());
  });
});
