import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import NewGraduationPlanPage from '../src/pages/graduationPlans/NewGraduationPlanPage';
import { NotifyProvider } from '../src/ui';
import { getAcademicHistory } from '../src/api/academicHistory';
import {
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
  getRejectedExitExam,
} from '../src/api/graduationPlans';
import {
  HISTORY,
  PLAN_TERMS,
  SAVED,
  loadCourses,
  renderPage,
  serverError,
} from './helpers/graduationPlanPage';

// REQ-113 and REQ-103 on the plan page: the Coordinator's rejection note on a draft that was sent back; a draft or a
// submitted plan next to another advisor's accepted plan; and answers of older requests that must not change the page.

vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({
  createGraduationPlan: vi.fn(),
  updateGraduationPlan: vi.fn(),
  submitGraduationPlan: vi.fn(),
  getApprovedExitExam: vi.fn(),
  getRejectedExitExam: vi.fn(),
  getDraftGraduationPlan: vi.fn(),
  getPlanTerms: vi.fn(),
}));
vi.mock('../src/api/graduationPlanDelete', () => ({ deleteGraduationPlan: vi.fn() }));

const ADVISOR = 'advisor-1';
const REJECTED_AT = '2026-11-12T09:30:00.000Z';

const rejectedDraft = (note = 'Place CSEN 802 earlier.', at = REJECTED_AT) => ({
  ...SAVED,
  status: 'draft',
  advisor: ADVISOR,
  history: [
    { status: 'draft', by: ADVISOR, at: '2026-11-05T09:30:00.000Z', note: 'Plan created' },
    { status: 'submitted', by: ADVISOR, at: '2026-11-06T09:30:00.000Z', note: 'Plan submitted' },
    {
      status: 'draft',
      by: 'coordinator-1',
      ...(at ? { at } : {}),
      ...(note === null ? {} : { note }),
    },
  ],
});

const BUTTONS = [
  'Update plan',
  'Delete draft',
  'Submit plan',
  'Create plan',
  'Save as draft',
  'Save changes',
];
const expectNoButtons = () => {
  for (const name of BUTTONS) expect(screen.queryByRole('button', { name })).toBeNull();
};

beforeEach(() => {
  vi.resetAllMocks();
  getAcademicHistory.mockResolvedValue(HISTORY);
  getPlanTerms.mockResolvedValue(PLAN_TERMS);
  getApprovedExitExam.mockResolvedValue(null);
  getDraftGraduationPlan.mockResolvedValue(SAVED);
});

describe('a draft the Coordinator sent back (REQ-113)', () => {
  it('shows the rejection note and its date, and the buttons of a draft', async () => {
    getDraftGraduationPlan.mockResolvedValue(rejectedDraft());
    renderPage();
    await loadCourses();

    expect(screen.getByText('The Coordinator rejected this plan')).toBeTruthy();
    const date = dayjs(REJECTED_AT).format('D MMM YYYY, HH:mm');
    expect(
      screen.getByText(
        new RegExp(
          `On ${date}: Note from coordinator: "Place CSEN 802 earlier\\." Change the plan, then submit it again\\.`,
        ),
      ),
    ).toBeTruthy();
    // It is still the advisor's draft: it can be updated, deleted and submitted again.
    expect(screen.getByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete draft' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit plan' })).toBeTruthy();
  });

  it('shows the note of the LATEST rejection', async () => {
    const plan = rejectedDraft('The second note.');
    plan.history.splice(2, 0, {
      status: 'draft',
      by: 'coordinator-1',
      at: '2026-11-08T09:30:00.000Z',
      note: 'The first note.',
    });
    getDraftGraduationPlan.mockResolvedValue(plan);
    renderPage();
    await loadCourses();

    expect(screen.getByText(/The second note\./)).toBeTruthy();
    expect(screen.queryByText(/The first note\./)).toBeNull();
  });

  it('says no note was given when the rejection has none', async () => {
    getDraftGraduationPlan.mockResolvedValue(rejectedDraft(null));
    renderPage();
    await loadCourses();
    expect(screen.getByText(/No note was given\. Change the plan/)).toBeTruthy();
  });

  it('leaves out the date when the rejection has none', async () => {
    getDraftGraduationPlan.mockResolvedValue(rejectedDraft('Fix the terms.', null));
    renderPage();
    await loadCourses();

    expect(screen.getByText('The Coordinator rejected this plan')).toBeTruthy();
    expect(
      screen.getByText(/^Note from coordinator: "Fix the terms\." Change the plan/),
    ).toBeTruthy();
  });

  it('shows nothing on a draft that was never rejected', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      ...SAVED,
      advisor: ADVISOR,
      history: [{ status: 'draft', by: ADVISOR, at: REJECTED_AT, note: 'Plan created' }],
    });
    renderPage();
    await loadCourses();
    expect(screen.queryByText('The Coordinator rejected this plan')).toBeNull();
  });

  it('shows nothing on a draft that has no history', async () => {
    renderPage();
    await loadCourses();
    expect(screen.queryByText('The Coordinator rejected this plan')).toBeNull();
  });

  it('shows nothing once the plan is submitted again, whatever its history says', async () => {
    getDraftGraduationPlan.mockResolvedValue({ ...rejectedDraft(), status: 'submitted' });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
    expect(await screen.findByText('Submitted plan')).toBeTruthy();
    expect(screen.queryByText('The Coordinator rejected this plan')).toBeNull();
  });
});

describe("the Coordinator's note on an accepted plan (REQ-113)", () => {
  const ACCEPTED_AT = '2026-11-13T09:30:00.000Z';
  const open = () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
  };

  it('shows the note and its date to the advisor of the accepted plan', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      ...SAVED,
      status: 'accepted',
      advisor: ADVISOR,
      decidedAt: ACCEPTED_AT,
      responseNote: 'The plan is complete.',
    });
    open();

    expect(await screen.findByText('The Coordinator accepted this plan')).toBeTruthy();
    const date = dayjs(ACCEPTED_AT).format('D MMM YYYY, HH:mm');
    expect(
      screen.getByText(`On ${date}: Note from coordinator: "The plan is complete."`),
    ).toBeTruthy();
  });

  it('says no note was given, and leaves out the date, when there are none', async () => {
    getDraftGraduationPlan.mockResolvedValue({ ...SAVED, status: 'accepted', advisor: ADVISOR });
    open();

    expect(await screen.findByText('The Coordinator accepted this plan')).toBeTruthy();
    expect(screen.getByText('No note was given.')).toBeTruthy();
  });

  it('shows nothing to an advisor who only learns that the student is closed (the hidden stub)', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      _id: 'p9',
      status: 'accepted',
      terms: [],
      hidden: true,
    });
    open();

    expect(await screen.findByText('Accepted graduation plan')).toBeTruthy();
    expect(screen.queryByText('The Coordinator accepted this plan')).toBeNull();
  });

  it('shows nothing on a plan that is not accepted', async () => {
    open();
    expect(await screen.findByText('Draft plan')).toBeTruthy();
    expect(screen.queryByText('The Coordinator accepted this plan')).toBeNull();
  });
});

describe("the Coordinator's note on the exit exam of the student (REQ-109)", () => {
  const APPROVED = {
    _id: 'e1',
    courseCode: 'CSEN 803',
    reason: 'Failed once.',
    responseNote: 'Approved: the last step.',
  };
  const REJECTED = {
    _id: 'e2',
    courseCode: 'CSEN 702',
    reason: 'Failed once.',
    responseNote: 'Place it in a term.',
  };

  it("shows the Coordinator's note inside the approved exit exam box", async () => {
    getApprovedExitExam.mockResolvedValue(APPROVED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Approved exit exam')).toBeTruthy();
    expect(
      screen.getByText(
        /Reason given: Failed once\. Coordinator's note: "Approved: the last step\."/,
      ),
    ).toBeTruthy();
  });

  it('shows no note line when the approval has none', async () => {
    getApprovedExitExam.mockResolvedValue({ ...APPROVED, responseNote: '' });
    renderPage();
    await loadCourses();

    expect(screen.getByText(/Reason given: Failed once\./)).toBeTruthy();
    expect(screen.queryByText(/Coordinator's note/)).toBeNull();
  });

  it('tells the advisor the request was rejected, with the note', async () => {
    getRejectedExitExam.mockResolvedValue(REJECTED);
    renderPage();
    await loadCourses();

    expect(screen.getByText('Exit exam request rejected')).toBeTruthy();
    expect(
      screen.getByText(
        /The Coordinator rejected the exit exam request for CSEN 702\. Coordinator's note: "Place it in a term\."$/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Place the course in a term/)).toBeNull();
  });

  it('tells the advisor the request was rejected when the rejection has no note', async () => {
    getRejectedExitExam.mockResolvedValue({ ...REJECTED, responseNote: '' });
    renderPage();
    await loadCourses();

    expect(screen.getByText(/rejected the exit exam request for CSEN 702\.$/)).toBeTruthy();
    expect(screen.queryByText(/Place the course in a term/)).toBeNull();
    expect(screen.queryByText(/Coordinator's note/)).toBeNull();
  });

  it('shows no rejection notice when there is none', async () => {
    renderPage();
    await loadCourses();
    expect(screen.queryByText('Exit exam request rejected')).toBeNull();
  });

  it('shows no rejection notice when an exit exam is approved', async () => {
    getApprovedExitExam.mockResolvedValue(APPROVED);
    getRejectedExitExam.mockResolvedValue(REJECTED);
    renderPage();
    await loadCourses();
    expect(screen.queryByText('Exit exam request rejected')).toBeNull();
  });
});

describe("another advisor's plan was accepted (REQ-113 and REQ-106)", () => {
  it('a saved draft is shown read-only, with the line that the student has an accepted plan and no button', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      ...SAVED,
      advisor: ADVISOR,
      acceptedElsewhere: true,
    });
    renderPage();
    await screen.findByLabelText(/Student ID/);
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Draft graduation plan')).toBeTruthy();
    expect(screen.getByText('This is your saved draft. Only you can see it.')).toBeTruthy();
    expect(screen.getByText('This student already has an accepted plan')).toBeTruthy();
    expect(
      screen.getByText(
        /A graduation plan was already accepted for Ahmed Hassan, so you can't take any action on your draft\./,
      ),
    ).toBeTruthy();
    expect(screen.getByText('Draft plan')).toBeTruthy();
    expectNoButtons();
    expect(screen.queryByText('No graduation plan yet')).toBeNull();
  });

  it('a submitted plan is shown read-only, with the line that the student has an accepted plan, and nothing about taking action', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      ...SAVED,
      status: 'submitted',
      advisor: ADVISOR,
      acceptedElsewhere: true,
    });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Submitted graduation plan')).toBeTruthy();
    expect(
      screen.getByText(
        'This plan was submitted, but another plan was accepted for this student, so it can no longer be decided or changed.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('This student already has an accepted plan')).toBeTruthy();
    expect(
      screen.getByText(/A graduation plan was already accepted for Ahmed Hassan\./),
    ).toBeTruthy();
    expect(screen.queryByText(/take any action/)).toBeNull();
    expect(screen.getByText('Submitted plan')).toBeTruthy();
    expectNoButtons();
  });

  it('a submitted plan with no other accepted plan keeps its own description and shows no warning', async () => {
    getDraftGraduationPlan.mockResolvedValue({ ...SAVED, status: 'submitted', advisor: ADVISOR });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(
      await screen.findByText(
        "This plan was submitted. It waits for the Coordinator's decision and can no longer be changed.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText('This student already has an accepted plan')).toBeNull();
  });

  it('with no plan of its own the advisor sees only that the student is closed, with no plan card and no button', async () => {
    getDraftGraduationPlan.mockResolvedValue({
      _id: 'p9',
      status: 'accepted',
      terms: [],
      hidden: true,
    });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Accepted graduation plan')).toBeTruthy();
    expect(
      screen.getByText(
        'A graduation plan was accepted for this student, so no plan can be created or submitted.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Accepted plan')).toBeNull();
    expect(screen.queryByText('This student already has an accepted plan')).toBeNull();
    expectNoButtons();
  });

  it('the owner of the accepted plan sees it in full, read-only', async () => {
    getDraftGraduationPlan.mockResolvedValue({ ...SAVED, status: 'accepted', advisor: ADVISOR });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));

    expect(await screen.findByText('Accepted plan')).toBeTruthy();
    expect(screen.queryByText('This student already has an accepted plan')).toBeNull();
    expectNoButtons();
  });
});

describe('answers of older requests do not change the page (the "Create plan" button needed two clicks)', () => {
  function Switcher() {
    const navigate = useNavigate();
    return (
      <button type="button" onClick={() => navigate('/graduation-plans/new?studentId=64-10002')}>
        Switch student
      </button>
    );
  }

  it('a slow answer for the first student does not close the panel the advisor opened for the second', async () => {
    let answerLate;
    getAcademicHistory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerLate = resolve;
        }),
    );
    getDraftGraduationPlan.mockResolvedValue(null);
    render(
      <MemoryRouter initialEntries={['/graduation-plans/new?studentId=64-10001']}>
        <NotifyProvider>
          <Switcher />
          <NewGraduationPlanPage />
        </NotifyProvider>
      </MemoryRouter>,
    );

    // The advisor moves on to another student; the answer for the first one has not arrived yet.
    fireEvent.click(screen.getByRole('button', { name: 'Switch student' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    expect(await screen.findByRole('combobox', { name: 'Term for CSEN 801' })).toBeTruthy();
    expect(screen.getByText(/Ahmed Hassan is in/)).toBeTruthy();

    // The late answer arrives: it is ignored.
    await act(async () => {
      answerLate({ ...HISTORY, student: { ...HISTORY.student, fullName: 'Old Student' } });
    });
    expect(screen.getByRole('combobox', { name: 'Term for CSEN 801' })).toBeTruthy();
    expect(screen.getByText(/Ahmed Hassan is in/)).toBeTruthy();
    expect(screen.queryByText(/Old Student/)).toBeNull();
  });

  it('a slow failure for the first student does not show an error on the second', async () => {
    let failLate;
    getAcademicHistory.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          failLate = reject;
        }),
    );
    getDraftGraduationPlan.mockResolvedValue(null);
    render(
      <MemoryRouter initialEntries={['/graduation-plans/new?studentId=64-10001']}>
        <NotifyProvider>
          <Switcher />
          <NewGraduationPlanPage />
        </NotifyProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Switch student' }));
    expect(await screen.findByRole('button', { name: 'Create plan' })).toBeTruthy();

    await act(async () => {
      failLate(serverError('Old student failed', 404));
    });
    expect(screen.queryByText('Old student failed')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create plan' })).toBeTruthy();
  });

  it('typing another student ID while one is loading drops the answer for the first', async () => {
    let answerLate;
    getAcademicHistory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerLate = resolve;
        }),
    );
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
    // While it loads, the advisor changes the ID.
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-1' } });

    await act(async () => {
      answerLate(HISTORY);
    });
    expect(screen.queryByText('No graduation plan yet')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create plan' })).toBeNull();
    expect(screen.getByLabelText(/Student ID/).value).toBe('64-1');
    // The button is usable again at once, not stuck loading.
    expect(screen.getByRole('button', { name: 'Go to graduation plan' }).disabled).toBe(false);
  });

  it('a failure of the dropped request shows no error either', async () => {
    let failLate;
    getAcademicHistory.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          failLate = reject;
        }),
    );
    renderPage();
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
    fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-1' } });

    await act(async () => {
      failLate(serverError('Student not found', 404));
    });
    expect(screen.queryByText('Student not found')).toBeNull();
  });
});
