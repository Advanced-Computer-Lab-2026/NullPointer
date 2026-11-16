import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import NewGraduationPlanPage from '../src/pages/graduationPlans/NewGraduationPlanPage';
import { NotifyProvider } from '../src/ui';
import { getAcademicHistory } from '../src/api/academicHistory';
import {
  createGraduationPlan,
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
  submitGraduationPlan,
  updateGraduationPlan,
} from '../src/api/graduationPlans';
import {
  HISTORY,
  PLAN_TERMS,
  SAVED,
  assign,
  expectInAssignCard,
  loadCourses,
  openCreate,
  openUpdate,
  serverError,
} from './helpers/graduationPlanPage';

// REQ-107: "Submit plan" sends the plan on the screen (the full list of terms), with or without a saved draft, and
// saves nothing first. It sits next to "Save as draft" on the panel, and on the saved draft card. It asks for a
// confirmation, and the server decides whether the plan can be submitted (server/tests/graduation-plan-submit.test.js).

vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({
  createGraduationPlan: vi.fn(),
  updateGraduationPlan: vi.fn(),
  getApprovedExitExam: vi.fn(),
  getRejectedExitExam: vi.fn(),
  getDraftGraduationPlan: vi.fn(),
  getPlanTerms: vi.fn(),
  submitGraduationPlan: vi.fn(),
}));
vi.mock('../src/api/graduationPlanDelete', () => ({ deleteGraduationPlan: vi.fn() }));

const renderWithHome = () =>
  render(
    <MemoryRouter initialEntries={['/graduation-plans/new']}>
      <NotifyProvider>
        <Routes>
          <Route path="/graduation-plans/new" element={<NewGraduationPlanPage />} />
        </Routes>
      </NotifyProvider>
    </MemoryRouter>,
  );

// After a submit the page shows the submitted plan, read-only, in place of the draft: no way to change, delete or
// submit it again.
async function expectSubmittedCard() {
  expect(await screen.findByText('Submitted plan')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByText('Draft plan')).toBeNull();
  expect(screen.getByText('Submitted graduation plan')).toBeTruthy();
  for (const name of [
    'Submit plan',
    'Delete draft',
    'Update plan',
    'Create plan',
    'Save as draft',
    'Save changes',
  ]) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
}

const submitButton = () => screen.getByRole('button', { name: 'Submit plan' });

// The Cancel of the assign panel. The Student ID card above it has its own Cancel (back to Home), so the panel's is the
// last one on the page.
const panelCancel = () => screen.getAllByRole('button', { name: 'Cancel' }).at(-1);

const openDialog = () => {
  fireEvent.click(submitButton());
  return screen.findByRole('dialog');
};

const confirm = (dialog) =>
  fireEvent.click(within(dialog).getByRole('button', { name: 'Submit plan' }));

// What the saved draft (SAVED) puts on the screen: 801 in Winter 9 and 802 in Spring 10, 803 not assigned.
const SAVED_ON_SCREEN = [
  { season: 'Winter', semester: 9, courseCodes: ['CSEN 801'] },
  { season: 'Spring', semester: 10, courseCodes: ['CSEN 802'] },
];

beforeEach(() => {
  vi.resetAllMocks();
  getAcademicHistory.mockResolvedValue(HISTORY);
  getPlanTerms.mockResolvedValue(PLAN_TERMS);
  getApprovedExitExam.mockResolvedValue(null);
  getDraftGraduationPlan.mockResolvedValue(SAVED);
});

describe('where the "Submit plan" button is', () => {
  it('is on the card of a saved draft', async () => {
    renderWithHome();
    await loadCourses();

    expect(submitButton()).toBeTruthy();
  });

  it('is not shown before a student is loaded, nor before "Create plan" is pressed', async () => {
    renderWithHome();
    expect(screen.queryByRole('button', { name: 'Submit plan' })).toBeNull();

    getDraftGraduationPlan.mockResolvedValue(null);
    await loadCourses();
    expect(screen.queryByRole('button', { name: 'Submit plan' })).toBeNull();
  });

  it('is next to "Save as draft" on the panel of a new plan, without a saved draft', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    renderWithHome();
    await loadCourses();
    await openCreate();

    expectInAssignCard('Save as draft', 'Submit plan');
  });

  it('while a saved draft is open for changes it is on the panel, and the card has none', async () => {
    renderWithHome();
    await loadCourses();
    await openUpdate();

    expectInAssignCard('Save changes', 'Submit plan');
    expect(screen.getAllByRole('button', { name: 'Submit plan' })).toHaveLength(1);
  });
});

describe('Cancel on the panel', () => {
  it('closes the panel of a new plan without saving or submitting, and the choices are dropped', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    renderWithHome();
    await loadCourses();
    await openCreate();
    assign('CSEN 801', 'Winter 9');

    fireEvent.click(panelCancel());

    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
    expect(screen.getByText('No graduation plan yet')).toBeTruthy();
    expect(createGraduationPlan).not.toHaveBeenCalled();
    expect(submitGraduationPlan).not.toHaveBeenCalled();
    await openCreate();
    expect(screen.getByRole('combobox', { name: 'Term for CSEN 801' }).textContent).not.toBe(
      'Winter 9',
    );
  });

  it('closes the panel of a saved draft and puts back the saved terms', async () => {
    renderWithHome();
    await loadCourses();
    await openUpdate();
    assign('CSEN 801', 'Spring 10');

    fireEvent.click(panelCancel());

    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
    expect(updateGraduationPlan).not.toHaveBeenCalled();
    await openUpdate();
    expect(screen.getByRole('combobox', { name: 'Term for CSEN 801' }).textContent).toBe(
      'Winter 9',
    );
  });
});

describe('a plan that was already submitted', () => {
  it('opens read-only for the advisor who submitted it: no Submit, Delete, Update or Create', async () => {
    getDraftGraduationPlan.mockResolvedValue({ ...SAVED, status: 'submitted' });
    renderWithHome();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    await expectSubmittedCard();
    expect(screen.getByText('Submitted')).toBeTruthy();
    expect(screen.getByText('CSEN 802')).toBeTruthy();
    expect(screen.queryByText('No graduation plan yet')).toBeNull();
  });
});

describe('a student with an accepted plan', () => {
  it('says from the start that no plan can be created or submitted, with no Create, Save or Submit button', async () => {
    getDraftGraduationPlan.mockResolvedValue({ ...SAVED, status: 'accepted' });
    renderWithHome();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Accepted plan')).toBeTruthy();
    expect(screen.getByText('Accepted graduation plan')).toBeTruthy();
    expect(screen.getByText(/no plan can be created or submitted/)).toBeTruthy();
    for (const name of [
      'Submit plan',
      'Delete draft',
      'Update plan',
      'Create plan',
      'Save as draft',
      'Save changes',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByText('No graduation plan yet')).toBeNull();
  });
});

describe('a student whose accepted plan belongs to another advisor', () => {
  it('says the student is closed, shows no plan and no button', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      _id: 'p9',
      status: 'accepted',
      terms: [],
      hidden: true,
    });
    renderWithHome();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Accepted graduation plan')).toBeTruthy();
    expect(screen.getByText(/no plan can be created or submitted/)).toBeTruthy();
    // No card with the plan, and nothing to press.
    expect(screen.queryByText('Accepted plan')).toBeNull();
    expect(screen.queryByText('Draft plan')).toBeNull();
    for (const name of ['Submit plan', 'Delete draft', 'Update plan', 'Create plan']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });
});

describe('the confirmation', () => {
  it('says a submitted plan cannot be changed, and sends nothing yet', async () => {
    renderWithHome();
    await loadCourses();
    const dialog = await openDialog();

    expect(within(dialog).getByText('Submit this plan?')).toBeTruthy();
    expect(
      within(dialog).getByText(/cannot be changed while it waits for the Coordinator's decision/),
    ).toBeTruthy();
    expect(submitGraduationPlan).not.toHaveBeenCalled();
  });

  it('Cancel closes it without sending anything, and the draft card stays', async () => {
    renderWithHome();
    await loadCourses();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(submitGraduationPlan).not.toHaveBeenCalled();
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(submitButton()).toBeTruthy();
  });
});

describe('submitting without saving first', () => {
  it('sends the terms on the screen without a draft, and saves nothing', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    submitGraduationPlan.mockResolvedValue({ ...SAVED, status: 'submitted' });
    renderWithHome();
    await loadCourses();
    await openCreate();
    assign('CSEN 801', 'Winter 9');
    assign('CSEN 802', 'Spring 10');
    const dialog = await openDialog();
    confirm(dialog);

    await expectSubmittedCard();
    expect(submitGraduationPlan).toHaveBeenCalledTimes(1);
    expect(submitGraduationPlan).toHaveBeenCalledWith('64-10001', SAVED_ON_SCREEN, false);
    expect(createGraduationPlan).not.toHaveBeenCalled();
    expect(updateGraduationPlan).not.toHaveBeenCalled();
    expect(await screen.findByText(/Graduation plan submitted/)).toBeTruthy();
  });

  it('sends the whole list of the screen for an open draft, not only what changed, and saves nothing', async () => {
    submitGraduationPlan.mockResolvedValue({ ...SAVED, status: 'submitted' });
    renderWithHome();
    await loadCourses();
    await openUpdate();
    // Only CSEN 802 changes (Spring 10 -> Summer 10); CSEN 801 stays where the draft had it.
    assign('CSEN 802', 'Summer 10');
    const dialog = await openDialog();
    confirm(dialog);

    await expectSubmittedCard();
    expect(submitGraduationPlan).toHaveBeenCalledWith(
      '64-10001',
      [
        { season: 'Winter', semester: 9, courseCodes: ['CSEN 801'] },
        { season: 'Summer', semester: 10, courseCodes: ['CSEN 802'] },
      ],
      false,
    );
    expect(updateGraduationPlan).not.toHaveBeenCalled();
  });
});

describe('submitting from the saved draft card', () => {
  it('sends the same data: the terms of the draft, once, and shows the submitted plan instead of the draft', async () => {
    submitGraduationPlan.mockResolvedValue({ ...SAVED, status: 'submitted' });
    renderWithHome();
    await loadCourses();
    const dialog = await openDialog();
    confirm(dialog);

    await expectSubmittedCard();
    expect(submitGraduationPlan).toHaveBeenCalledTimes(1);
    expect(submitGraduationPlan).toHaveBeenCalledWith('64-10001', SAVED_ON_SCREEN, false);
    expect(await screen.findByText(/Graduation plan submitted/)).toBeTruthy();
  });

  it('shows the message of the server and keeps the page as it is when the plan cannot be submitted', async () => {
    submitGraduationPlan.mockRejectedValue(
      serverError(
        'Cannot save the plan: these remaining courses are not assigned to a term: CSEN 803',
        400,
      ),
    );
    renderWithHome();
    await loadCourses();
    const dialog = await openDialog();
    confirm(dialog);

    expect(await screen.findByText(/not assigned to a term: CSEN 803/)).toBeTruthy();
    expect(screen.getByText('The plan could not be submitted')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Nothing is cleared: the page, the card and its buttons are still there.
    expect(screen.queryByText('Submitted plan')).toBeNull();
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(submitButton()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete draft' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
  });

  it('shows the message of the server on the panel too, keeping the choices', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    submitGraduationPlan.mockRejectedValue(
      serverError('A graduation plan for this student was already accepted', 409),
    );
    renderWithHome();
    await loadCourses();
    await openCreate();
    assign('CSEN 801', 'Winter 9');
    const dialog = await openDialog();
    confirm(dialog);

    expect(await screen.findByText(/already accepted/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('Submitted plan')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Term for CSEN 801' }).textContent).toBe(
      'Winter 9',
    );
  });

  it('hides the message of the server once a term is changed', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    submitGraduationPlan.mockRejectedValue(
      serverError(
        'Cannot save the plan: these remaining courses are not assigned to a term: CSEN 803',
        400,
      ),
    );
    renderWithHome();
    await loadCourses();
    await openCreate();
    assign('CSEN 801', 'Winter 9');
    confirm(await openDialog());
    expect(await screen.findByText('The plan could not be submitted')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    assign('CSEN 802', 'Spring 10');
    expect(screen.queryByText('The plan could not be submitted')).toBeNull();
  });

  it('disables the buttons of the card while sending, so it cannot be sent twice', async () => {
    let finish;
    submitGraduationPlan.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderWithHome();
    await loadCourses();
    const dialog = await openDialog();
    confirm(dialog);

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).disabled).toBe(true),
    );
    // The dialog is open, so the page behind it is hidden from the accessibility tree. The dialog sits in a portal
    // after the page, so the first button with a name is the one of the card.
    const behind = (name) => screen.getAllByRole('button', { name, hidden: true })[0];
    expect(behind('Submit plan').disabled).toBe(true);
    expect(behind('Delete draft').disabled).toBe(true);
    expect(submitGraduationPlan).toHaveBeenCalledTimes(1);

    finish({ ...SAVED, status: 'submitted' });
    await expectSubmittedCard();
    expect(submitGraduationPlan).toHaveBeenCalledTimes(1);
  });

  it('disables both buttons of the panel while sending', async () => {
    getDraftGraduationPlan.mockResolvedValue(null);
    let finish;
    submitGraduationPlan.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderWithHome();
    await loadCourses();
    await openCreate();
    assign('CSEN 801', 'Winter 9');
    const dialog = await openDialog();
    confirm(dialog);

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).disabled).toBe(true),
    );
    const behind = (name) => screen.getAllByRole('button', { name, hidden: true })[0];
    expect(behind('Submit plan').disabled).toBe(true);
    expect(behind('Save as draft').disabled).toBe(true);

    finish({ ...SAVED, status: 'submitted' });
    await expectSubmittedCard();
  });
});
