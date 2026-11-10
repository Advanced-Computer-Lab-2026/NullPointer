import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AxiosError } from 'axios';
import NewGraduationPlanPage from '../src/pages/graduationPlans/NewGraduationPlanPage';
import { NotifyProvider } from '../src/ui';
import { getAcademicHistory } from '../src/api/academicHistory';
import {
  createGraduationPlan,
  getApprovedExitExam,
  getDraftGraduationPlan,
  updateGraduationPlan,
} from '../src/api/graduationPlans';

// REQ-103 and REQ-104: the graduation plan page. The advisor chooses the term of every remaining course; a draft saved
// earlier opens for editing. The rules (seasons, prerequisites, credit hours) are checked by the server and tested in
// server/tests/graduation-plan-rules.test.js and graduation-plans.routes.test.js.

vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({
  createGraduationPlan: vi.fn(),
  updateGraduationPlan: vi.fn(),
  getApprovedExitExam: vi.fn(),
  getDraftGraduationPlan: vi.fn(),
}));

// Three remaining courses: 801 (Winter or Spring), 802 (Spring or Summer, needs 801), 803 (Winter only, failed).
const HISTORY = {
  student: { fullName: 'Ahmed Hassan', studentId: '64-10001' },
  remainingNote: null,
  remainingCourses: [
    {
      code: 'CSEN 801',
      name: 'Machine Learning',
      creditHours: 6,
      prerequisites: [],
      offeringSeasons: ['Winter', 'Spring'],
      status: 'not_taken',
    },
    {
      code: 'CSEN 802',
      name: 'Computer Vision',
      creditHours: 6,
      prerequisites: ['CSEN 801'],
      offeringSeasons: ['Spring', 'Summer'],
      status: 'not_taken',
    },
    {
      code: 'CSEN 803',
      name: 'Seminar',
      creditHours: 4,
      prerequisites: [],
      offeringSeasons: ['Winter'],
      status: 'failed',
    },
  ],
};

const serverError = (message, status = 400) =>
  new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    data: { success: false, message },
  });

beforeEach(() => {
  vi.resetAllMocks();
  getAcademicHistory.mockResolvedValue(HISTORY);
  getApprovedExitExam.mockResolvedValue(null); // no exit exam unless a test says so
  getDraftGraduationPlan.mockResolvedValue(null); // no saved draft unless a test says so
});

const renderPage = (url = '/graduation-plans/new') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <NotifyProvider>
        <NewGraduationPlanPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

// Types a student ID and loads that student's remaining courses.
async function loadCourses(studentId = '64-10001') {
  fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: studentId } });
  fireEvent.click(screen.getByRole('button', { name: 'Show remaining courses' }));
  // CSEN 801 is also the prerequisite of CSEN 802, so wait for the course's own select instead of its code.
  await screen.findByRole('combobox', { name: 'Term for CSEN 801' });
}

// Chooses a season in the select of one course, through MUI's accessible combobox and listbox.
function assign(code, season) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: `Term for ${code}` }));
  fireEvent.click(screen.getByRole('option', { name: season }));
}

describe('NewGraduationPlanPage: the remaining courses (REQ-103)', () => {
  it('loads the remaining courses of the student ID that was typed and lists them', async () => {
    renderPage();
    await loadCourses();

    expect(getAcademicHistory).toHaveBeenCalledWith('64-10001');
    for (const text of ['Machine Learning', 'CSEN 802', 'Computer Vision', 'CSEN 803', 'Seminar']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    // CSEN 801 is shown twice: as a course and as the prerequisite of CSEN 802.
    expect(screen.getAllByText('CSEN 801')).toHaveLength(2);
    // Offering seasons and the status of a failed course are shown.
    expect(screen.getByText('Winter, Spring')).toBeTruthy();
    expect(screen.getByText('Spring, Summer')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText(/has 3 remaining courses/)).toBeTruthy();
  });

  it('starts with the student ID of the link', () => {
    renderPage('/graduation-plans/new?student=64-10002');
    expect(screen.getByLabelText(/Student ID/).value).toBe('64-10002');
  });

  it('asks for a student ID before it loads anything', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Show remaining courses' }));
    expect(screen.getByText('Enter the ID of the student to plan for')).toBeTruthy();
    expect(getAcademicHistory).not.toHaveBeenCalled();
  });

  it('shows the error when the student cannot be loaded', async () => {
    getAcademicHistory.mockRejectedValue(serverError('Student not found', 404));
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-99999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show remaining courses' }));

    expect(await screen.findByText('Student not found')).toBeTruthy();
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
  });

  it('explains why there is nothing to assign (no declared major, or no remaining course)', async () => {
    getAcademicHistory.mockResolvedValue({
      ...HISTORY,
      remainingCourses: [],
      remainingNote: 'Remaining courses cannot be listed until the student has a declared major.',
    });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show remaining courses' }));
    expect(await screen.findByText(/declared major/)).toBeTruthy();

    getAcademicHistory.mockResolvedValue({ ...HISTORY, remainingCourses: [], remainingNote: null });
    fireEvent.click(screen.getByRole('button', { name: 'Show remaining courses' }));
    expect(
      await screen.findByText(/no remaining courses, so there is nothing to plan/),
    ).toBeTruthy();
  });

  it('forgets the courses when the student ID is changed', async () => {
    renderPage();
    await loadCourses();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-1' } });
    expect(screen.queryByText('Machine Learning')).toBeNull();
  });
});

describe('NewGraduationPlanPage: a draft saved earlier (REQ-104)', () => {
  // The draft the advisor saved before: 801 in Winter, 802 in Spring, 803 left out.
  const SAVED = {
    _id: 'p1',
    status: 'draft',
    updatedAt: '2026-11-05T09:30:00.000Z',
    terms: [
      { order: 1, season: 'Winter', courseCodes: ['CSEN 801'], creditHours: 6 },
      { order: 2, season: 'Spring', courseCodes: ['CSEN 802'], creditHours: 6 },
    ],
  };
  const seasonOf = (code) => screen.getByRole('combobox', { name: `Term for ${code}` }).textContent;

  it('looks the draft up for the student that was typed', async () => {
    renderPage();
    await loadCourses();
    expect(getDraftGraduationPlan).toHaveBeenCalledWith('64-10001');
  });

  it('finds the draft again: it says so, fills in its terms and offers "Save changes"', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Draft plan found')).toBeTruthy();
    expect(screen.getByText('Update graduation plan')).toBeTruthy();
    expect(seasonOf('CSEN 801')).toBe('Winter');
    expect(seasonOf('CSEN 802')).toBe('Spring');
    expect(seasonOf('CSEN 803')).toBe('Not assigned');
    // The saved plan is shown too, and the main button now saves changes instead of creating a plan.
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create plan' })).toBeNull();
    // Winter and Spring each hold one 6-hour course; Summer is empty.
    expect(screen.getAllByText('6 credit hours')).toHaveLength(2);
    expect(screen.getByText('0 credit hours')).toBeTruthy();
  });

  it('saves the changes to the draft with PATCH, not by creating a second plan', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    updateGraduationPlan.mockResolvedValue({
      ...SAVED,
      terms: [
        { order: 1, season: 'Winter', courseCodes: ['CSEN 801', 'CSEN 803'], creditHours: 10 },
        { order: 2, season: 'Spring', courseCodes: ['CSEN 802'], creditHours: 6 },
      ],
    });
    renderPage();
    await loadCourses();
    assign('CSEN 803', 'Winter');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith('p1', [
        { season: 'Winter', courseCodes: ['CSEN 801', 'CSEN 803'] },
        { season: 'Spring', courseCodes: ['CSEN 802'] },
      ]),
    );
    expect(createGraduationPlan).not.toHaveBeenCalled();
    // The saved plan below shows the new terms.
    expect(await screen.findByText('CSEN 801, CSEN 803')).toBeTruthy();
  });

  it('lets the advisor save an unfinished draft, even one with no course at all', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    updateGraduationPlan.mockResolvedValue({ ...SAVED, terms: [] });
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Not assigned');
    assign('CSEN 802', 'Not assigned');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateGraduationPlan).toHaveBeenCalledWith('p1', []));
    expect(await screen.findByText('No terms in this plan yet')).toBeTruthy();
  });

  it('shows the problems when the server refuses the changes, and keeps the choices', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    updateGraduationPlan.mockRejectedValue(
      serverError('Cannot save the plan: CSEN 802 must come after its prerequisite CSEN 801'),
    );
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByText('CSEN 802 must come after its prerequisite CSEN 801'),
    ).toBeTruthy();
    expect(seasonOf('CSEN 801')).toBe('Spring');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('warns about a course of the saved plan that is not remaining any more', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      ...SAVED,
      terms: [
        { order: 1, season: 'Winter', courseCodes: ['CSEN 801', 'CSEN 555'], creditHours: 12 },
      ],
    });
    renderPage();
    await loadCourses();

    expect(screen.getByText('Some courses are no longer remaining')).toBeTruthy();
    expect(
      screen.getByText(/CSEN 555 is in the saved plan but is no longer remaining/),
    ).toBeTruthy();
    expect(seasonOf('CSEN 801')).toBe('Winter');
  });

  it('turns into an editor right after the plan is created, so it can be updated at once', async () => {
    createGraduationPlan.mockResolvedValue({
      ...SAVED,
      terms: [{ order: 1, season: 'Winter', courseCodes: ['CSEN 801'], creditHours: 6 }],
    });
    updateGraduationPlan.mockResolvedValue({ ...SAVED, terms: [] });
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    // The form stays, now to update the plan that was just created.
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.getByText('Update graduation plan')).toBeTruthy();
    expect(screen.queryByText('Draft plan found')).toBeNull();

    assign('CSEN 802', 'Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(updateGraduationPlan).toHaveBeenCalledWith('p1', [
        { season: 'Winter', courseCodes: ['CSEN 801'] },
        { season: 'Spring', courseCodes: ['CSEN 802'] },
      ]),
    );
    expect(createGraduationPlan).toHaveBeenCalledTimes(1);
  });

  it('forgets the draft when the student ID is changed', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage();
    await loadCourses();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-2' } });

    expect(screen.queryByText('Draft plan found')).toBeNull();
    expect(screen.getByText('New graduation plan')).toBeTruthy();
  });
});

describe('NewGraduationPlanPage: Cancel', () => {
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

describe('NewGraduationPlanPage: the approved exit exam', () => {
  const EXIT_EXAM = {
    _id: 'x1',
    courseCode: 'CSEN 803',
    reason: 'Failed the course once',
    decidedAt: '2026-10-14T12:00:00.000Z',
  };

  it('shows nothing about an exit exam when the student has none', async () => {
    renderPage();
    await loadCourses();
    expect(getApprovedExitExam).toHaveBeenCalledWith('64-10001');
    expect(screen.queryByText('Approved exit exam')).toBeNull();
    expect(screen.queryByText('Exit exam approved')).toBeNull();
    expect(screen.getByText(/0 of the 3 that need a term are assigned/)).toBeTruthy();
    // The page says so, instead of leaving the advisor to wonder whether the exit exam was looked up.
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
    expect(screen.getByText('Exit exam approved')).toBeTruthy(); // the chip in the course's row
    expect(screen.getByText(/0 of the 2 that need a term are assigned/)).toBeTruthy();
    // The course's select says why it may stay without a term.
    expect(screen.getByRole('combobox', { name: 'Term for CSEN 803' }).textContent).toBe(
      'Covered by exit exam',
    );
    expect(screen.getByRole('combobox', { name: 'Term for CSEN 801' }).textContent).toBe(
      'Not assigned',
    );
  });

  it('creates the plan without a term for the course the exit exam covers', async () => {
    getApprovedExitExam.mockResolvedValue(EXIT_EXAM);
    createGraduationPlan.mockResolvedValue({
      _id: 'p1',
      status: 'draft',
      terms: [{ order: 1, season: 'Winter', courseCodes: ['CSEN 801'], creditHours: 6 }],
    });
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter');
    assign('CSEN 802', 'Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    await waitFor(() =>
      expect(createGraduationPlan).toHaveBeenCalledWith('64-10001', [
        { season: 'Winter', courseCodes: ['CSEN 801'] },
        { season: 'Spring', courseCodes: ['CSEN 802'] },
      ]),
    );
  });

  it('warns that an exit exam for a course that is not a failed remaining course replaces nothing', async () => {
    getApprovedExitExam.mockResolvedValue({ ...EXIT_EXAM, courseCode: 'CSEN 801' }); // not failed
    renderPage();
    await loadCourses();

    expect(screen.getByText('Approved exit exam does not apply')).toBeTruthy();
    expect(screen.getByText(/exit exam for CSEN 801, but it is not a failed course/)).toBeTruthy();
    expect(screen.queryByText('Exit exam approved')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Term for CSEN 801' }).textContent).toBe(
      'Not assigned',
    );
    expect(screen.getByText(/0 of the 3 that need a term are assigned/)).toBeTruthy();
  });

  it('shows the error when the exit exam cannot be read (for example another advisor’s student)', async () => {
    getApprovedExitExam.mockRejectedValue(
      serverError(
        'You can only create graduation plans for advising students assigned to you',
        403,
      ),
    );
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10002' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show remaining courses' }));

    expect(
      await screen.findByText(
        'You can only create graduation plans for advising students assigned to you',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Assign the remaining courses')).toBeNull();
  });
});

describe('NewGraduationPlanPage: choosing the terms', () => {
  it('offers only the seasons a course is offered in, plus "Not assigned"', async () => {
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

    expect(optionsOf('CSEN 801')).toEqual(['Not assigned', 'Winter', 'Spring']);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(optionsOf('CSEN 802')).toEqual(['Not assigned', 'Spring', 'Summer']);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(optionsOf('CSEN 803')).toEqual(['Not assigned', 'Winter']);
  });

  it('shows the credit hours chosen so far for each term', async () => {
    renderPage();
    await loadCourses();
    expect(screen.getAllByText('0 credit hours')).toHaveLength(3);

    assign('CSEN 801', 'Winter');
    assign('CSEN 803', 'Winter');
    assign('CSEN 802', 'Spring');

    expect(screen.getByText('10 credit hours')).toBeTruthy(); // Winter: 6 + 4
    expect(screen.getByText('6 credit hours')).toBeTruthy(); // Spring
    expect(screen.getByText('0 credit hours')).toBeTruthy(); // Summer
    expect(screen.getByText('2 courses')).toBeTruthy();
  });
});

describe('NewGraduationPlanPage: creating the plan', () => {
  const PLAN = {
    _id: 'p1',
    status: 'draft',
    terms: [
      { order: 1, season: 'Winter', courseCodes: ['CSEN 801', 'CSEN 803'], creditHours: 10 },
      { order: 2, season: 'Spring', courseCodes: ['CSEN 802'], creditHours: 6 },
    ],
  };

  it('sends the student and the chosen terms, skipping seasons with no course', async () => {
    createGraduationPlan.mockResolvedValue({
      ...PLAN,
      terms: [PLAN.terms[0], { ...PLAN.terms[1], order: 2 }],
    });
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter');
    assign('CSEN 803', 'Winter');
    assign('CSEN 802', 'Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    await waitFor(() =>
      expect(createGraduationPlan).toHaveBeenCalledWith('64-10001', [
        { season: 'Winter', courseCodes: ['CSEN 801', 'CSEN 803'] },
        { season: 'Spring', courseCodes: ['CSEN 802'] },
      ]),
    );
    // The draft is shown with its status.
    expect(await screen.findByText('Draft plan')).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByText('CSEN 801, CSEN 803')).toBeTruthy();
  });

  it('does not send an empty season', async () => {
    createGraduationPlan.mockResolvedValue(PLAN);
    renderPage();
    await loadCourses();
    assign('CSEN 802', 'Summer');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    await waitFor(() => expect(createGraduationPlan).toHaveBeenCalled());
    expect(createGraduationPlan.mock.calls[0][1]).toEqual([
      { season: 'Summer', courseCodes: ['CSEN 802'] },
    ]);
  });

  it('asks for at least one assigned course and sends nothing', async () => {
    renderPage();
    await loadCourses();
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(await screen.findByText('Assign at least one course to a term')).toBeTruthy();
    expect(createGraduationPlan).not.toHaveBeenCalled();
  });

  it('shows every problem the server lists and keeps the choices', async () => {
    createGraduationPlan.mockRejectedValue(
      serverError(
        'Cannot save the plan: CSEN 802 must come after its prerequisite CSEN 801; Winter has 30 credit hours, above the limit of 24; these remaining courses are not assigned to a term: CSEN 803',
      ),
    );
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Spring');
    assign('CSEN 802', 'Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(
      await screen.findByText('CSEN 802 must come after its prerequisite CSEN 801'),
    ).toBeTruthy();
    expect(screen.getByText('Winter has 30 credit hours, above the limit of 24')).toBeTruthy();
    expect(
      screen.getByText('these remaining courses are not assigned to a term: CSEN 803'),
    ).toBeTruthy();
    // The advisor can fix the choice: the courses and the button are still there.
    expect(screen.getByRole('button', { name: 'Create plan' })).toBeTruthy();
    expect(screen.getAllByText('12 credit hours')).toHaveLength(1);
  });

  it('shows a server error that is not a list of problems', async () => {
    createGraduationPlan.mockRejectedValue(
      serverError('You already have a draft graduation plan for this student', 409),
    );
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    expect(
      await screen.findAllByText('You already have a draft graduation plan for this student'),
    ).not.toHaveLength(0);
  });

  it('disables the button while the plan is being saved', async () => {
    let finish;
    createGraduationPlan.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderPage();
    await loadCourses();
    assign('CSEN 801', 'Winter');
    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));

    await waitFor(() => expect(createGraduationPlan).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /Create plan/ }).disabled).toBe(true);
    finish(PLAN);
    expect(await screen.findByText('Draft plan')).toBeTruthy();
  });
});
