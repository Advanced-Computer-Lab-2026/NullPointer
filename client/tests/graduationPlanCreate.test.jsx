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
  updateGraduationPlan,
} from '../src/api/graduationPlans';
import {
  HISTORY,
  PLAN_TERMS,
  assign,
  chosenTerm,
  loadCourses,
  renderPage,
  serverError,
} from './helpers/graduationPlanPage';

// REQ-103: the advisor creates a graduation plan. The first page takes the student ID; the plan page lists the remaining
// courses and the remaining terms, and "Create plan" saves a draft. The rules (seasons, prerequisites, credit hours)
// are checked by the server and tested in server/tests/graduation-plan-create.test.js.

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
  getApprovedExitExam.mockResolvedValue(null); // no exit exam unless a test says so
  getDraftGraduationPlan.mockResolvedValue(null); // no saved draft unless a test says so
});

describe('the first page: the student ID', () => {
  it('has a "Go to graduation plan" button next to the student ID', () => {
    renderPage();
    expect(screen.getByLabelText(/Student ID/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go to graduation plan' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show remaining courses' })).toBeNull();
  });

  it('starts with the student ID of the link', () => {
    renderPage('/graduation-plans/new?student=64-10002');
    expect(screen.getByLabelText(/Student ID/).value).toBe('64-10002');
  });

  it('asks for a student ID before it loads anything', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
    expect(screen.getByText('Enter the ID of the student to plan for')).toBeTruthy();
    expect(getAcademicHistory).not.toHaveBeenCalled();
  });

  it('loads the courses, the terms, the exit exam and the draft of the student ID that was typed', async () => {
    renderPage();
    await loadCourses();

    expect(getAcademicHistory).toHaveBeenCalledWith('64-10001');
    expect(getPlanTerms).toHaveBeenCalledWith('64-10001');
    expect(getApprovedExitExam).toHaveBeenCalledWith('64-10001');
    expect(getDraftGraduationPlan).toHaveBeenCalledWith('64-10001');
  });

  it('shows the error when the student cannot be loaded', async () => {
    getAcademicHistory.mockRejectedValue(serverError('Student not found', 404));
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-99999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Student not found')).toBeTruthy();
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
  });

  it('forgets the courses when the student ID is changed', async () => {
    renderPage();
    await loadCourses();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-1' } });
    expect(screen.queryByText('Machine Learning')).toBeNull();
  });

  describe('Cancel', () => {
    const renderWithHome = () =>
      render(
        <MemoryRouter initialEntries={['/graduation-plans/new']}>
          <NotifyProvider>
            <Routes>
              <Route path="/graduation-plans/new" element={<NewGraduationPlanPage />} />
              <Route path="/" element={<div>Home page</div>} />
              <Route path="/advising-students" element={<div>Advising students page</div>} />
            </Routes>
          </NotifyProvider>
        </MemoryRouter>,
      );

    it('goes Home from the student form, not to the advising students list', () => {
      renderWithHome();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByText('Home page')).toBeTruthy();
      expect(screen.queryByText('Advising students page')).toBeNull();
    });

    it('goes Home from the plan form too', async () => {
      renderWithHome();
      await loadCourses();
      fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[1]);
      expect(screen.getByText('Home page')).toBeTruthy();
    });
  });
});

describe('the plan page without a saved draft', () => {
  it('lists the remaining courses with their seasons and status', async () => {
    renderPage();
    await loadCourses();

    for (const text of ['Machine Learning', 'CSEN 802', 'Computer Vision', 'CSEN 803', 'Seminar']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    // CSEN 801 is shown twice: as a course and as the prerequisite of CSEN 802.
    expect(screen.getAllByText('CSEN 801')).toHaveLength(2);
    expect(screen.getByText('Winter, Spring')).toBeTruthy();
    expect(screen.getByText('Spring, Summer')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText(/is in semester 8 and has 3 remaining courses/)).toBeTruthy();
  });

  it('is a new plan: "New graduation plan", a "Create plan" button and nothing to update or delete', async () => {
    renderPage();
    await loadCourses();

    expect(screen.getByText('New graduation plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create plan' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
    expect(screen.queryByText('Draft plan found')).toBeNull();
  });

  it('shows every remaining term with its limit', async () => {
    renderPage();
    await loadCourses();

    for (const label of ['Summer 8', 'Winter 9', 'Spring 10', 'Summer 10']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('0 of 10 credit hours')).toBeTruthy();
    expect(screen.getByText('0 of 12 credit hours')).toBeTruthy();
    expect(screen.getAllByText('0 of 24 credit hours')).toHaveLength(2);
  });

  it('offers a course only the remaining terms of a season it is offered in, plus "Not assigned"', async () => {
    renderPage();
    await loadCourses();

    const optionsOf = (code) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: `Term for ${code}` }));
      const names = within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map((option) => option.textContent);
      fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
      return names;
    };

    expect(optionsOf('CSEN 801')).toEqual(['Not assigned', 'Winter 9', 'Spring 10']);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(optionsOf('CSEN 802')).toEqual([
      'Not assigned',
      'Summer 8',
      'Spring 10',
      'Summer 10',
    ]);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(optionsOf('CSEN 803')).toEqual(['Not assigned', 'Winter 9']);
  });

  it('shows the credit hours chosen so far for each term against its limit', async () => {
    renderPage();
    await loadCourses();

    assign('CSEN 801', 'Winter 9');
    assign('CSEN 803', 'Winter 9');
    assign('CSEN 802', 'Spring 10');

    expect(screen.getByText('10 of 24 credit hours')).toBeTruthy(); // Winter 9: 6 + 4
    expect(screen.getByText('6 of 24 credit hours')).toBeTruthy(); // Spring 10
    expect(screen.getByText('2 courses')).toBeTruthy();
  });

  it('warns when a term holds more than its limit', async () => {
    getPlanTerms.mockResolvedValue([{ season: 'Winter', semester: 9, limit: 8 }]);
    renderPage();
    await loadCourses();
    expect(screen.queryByText(/above the limit/)).toBeNull();

    assign('CSEN 801', 'Winter 9');
    assign('CSEN 803', 'Winter 9');

    expect(screen.getByText('10 of 8 credit hours')).toBeTruthy();
    expect(screen.getByText('2 courses (above the limit)')).toBeTruthy();
  });

  it('explains when there is no term left to plan', async () => {
    getPlanTerms.mockResolvedValue([]);
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('No term left to plan')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create plan' })).toBeNull();
  });

  it('explains why there is nothing to assign (no declared major, or no remaining course)', async () => {
    getAcademicHistory.mockResolvedValue({
      ...HISTORY,
      remainingCourses: [],
      remainingNote: 'Remaining courses cannot be listed until the student has a declared major.',
    });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
    expect(await screen.findByText(/declared major/)).toBeTruthy();

    getAcademicHistory.mockResolvedValue({ ...HISTORY, remainingCourses: [], remainingNote: null });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
    expect(
      await screen.findByText(/no remaining courses, so there is nothing to plan/),
    ).toBeTruthy();
  });
});

describe('Create plan', () => {
  const CREATED = {
    _id: 'p1',
    status: 'draft',
    terms: [{ order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 }],
  };

  it('saves the courses chosen so far, with the season and semester of each term', async () => {
    createGraduationPlan.mockResolvedValue(CREATED);
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter 9');
    assign('CSEN 802', 'Spring 10');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    await waitFor(() =>
      expect(createGraduationPlan).toHaveBeenCalledWith('64-10001', [
        { season: 'Winter', semester: 9, courseCodes: ['CSEN 801'] },
        { season: 'Spring', semester: 10, courseCodes: ['CSEN 802'] },
      ]),
    );
    expect(await screen.findByText('Graduation plan created as a draft')).toBeTruthy();
  });

  it('saves an unfinished plan: not every course needs a term', async () => {
    createGraduationPlan.mockResolvedValue(CREATED);
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    await waitFor(() =>
      expect(createGraduationPlan).toHaveBeenCalledWith('64-10001', [
        { season: 'Winter', semester: 9, courseCodes: ['CSEN 801'] },
      ]),
    );
    expect(screen.queryByText(/not assigned to a term/)).toBeNull();
  });

  it('needs at least one course in a term, and does not call the server without one', async () => {
    renderPage();
    await loadCourses();
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(await screen.findByText('Assign at least one course to a term')).toBeTruthy();
    expect(createGraduationPlan).not.toHaveBeenCalled();
  });

  it('turns into an update page right after the plan is created', async () => {
    createGraduationPlan.mockResolvedValue(CREATED);
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(await screen.findByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create plan' })).toBeNull();
    expect(screen.getByText('Update graduation plan')).toBeTruthy();
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(screen.queryByText('Draft plan found')).toBeNull();
  });

  it('shows every problem the server finds as a list, and keeps the choices', async () => {
    createGraduationPlan.mockRejectedValue(
      serverError(
        'Cannot save the plan: CSEN 802 must come after its prerequisite CSEN 801; Winter 9 has 30 credit hours, which is above its limit of 24 credit hours',
      ),
    );
    renderPage();
    await loadCourses();
    assign('CSEN 802', 'Spring 10');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(await screen.findByText('The plan could not be saved')).toBeTruthy();
    expect(screen.getByText('CSEN 802 must come after its prerequisite CSEN 801')).toBeTruthy();
    expect(
      screen.getByText('Winter 9 has 30 credit hours, which is above its limit of 24 credit hours'),
    ).toBeTruthy();
    expect(chosenTerm('CSEN 802')).toBe('Spring 10');
    expect(screen.getByRole('button', { name: 'Create plan' })).toBeTruthy();
    expect(updateGraduationPlan).not.toHaveBeenCalled();
  });

  it('shows a conflict message when a draft already exists', async () => {
    createGraduationPlan.mockRejectedValue(
      serverError('You already have a draft graduation plan for this student', 409),
    );
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter 9');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(
      (await screen.findAllByText('You already have a draft graduation plan for this student'))
        .length,
    ).toBeGreaterThan(0);
  });
});

describe('the approved exit exam', () => {
  const EXIT_EXAM = {
    _id: 'x1',
    courseCode: 'CSEN 803',
    reason: 'Failed the course once',
    decidedAt: '2026-10-14T12:00:00.000Z',
  };

  it('shows nothing about an exit exam when the student has none', async () => {
    renderPage();
    await loadCourses();

    expect(screen.queryByText('Approved exit exam')).toBeNull();
    expect(screen.queryByText('Exit exam approved')).toBeNull();
    expect(screen.getByText(/0 of the 3 that need a term are assigned/)).toBeTruthy();
    expect(screen.getByText(/This student has no approved exit exam/)).toBeTruthy();
  });

  it('explains the exit exam, marks the course it covers and does not count it as left to assign', async () => {
    getApprovedExitExam.mockResolvedValue(EXIT_EXAM);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Approved exit exam')).toBeTruthy();
    expect(
      screen.getByText(/CSEN 803 \(Seminar\) is a failed course with an approved exit exam/),
    ).toBeTruthy();
    expect(screen.getByText(/Reason given: Failed the course once/)).toBeTruthy();
    expect(screen.getByText('Exit exam approved')).toBeTruthy();
    expect(screen.getByText(/0 of the 2 that need a term are assigned/)).toBeTruthy();
    expect(chosenTerm('CSEN 803')).toBe('Covered by exit exam');
    expect(chosenTerm('CSEN 801')).toBe('Not assigned');
  });

  it('warns that an exit exam for a course that is not a failed remaining course replaces nothing', async () => {
    getApprovedExitExam.mockResolvedValue({ ...EXIT_EXAM, courseCode: 'CSEN 801' }); // not failed
    renderPage();
    await loadCourses();

    expect(screen.getByText('Approved exit exam does not apply')).toBeTruthy();
    expect(screen.queryByText('Exit exam approved')).toBeNull();
    expect(chosenTerm('CSEN 801')).toBe('Not assigned');
    expect(screen.getByText(/0 of the 3 that need a term are assigned/)).toBeTruthy();
  });

  it('shows the error when the exit exam cannot be read', async () => {
    getApprovedExitExam.mockRejectedValue(serverError('Student not found', 404));
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10002' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Student not found')).toBeTruthy();
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
  });
});
