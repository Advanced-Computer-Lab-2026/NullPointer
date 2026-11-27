import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DecideGraduationPlanDialog from '../src/pages/graduationPlans/DecideGraduationPlanDialog';
import { NotifyProvider } from '../src/ui';
import { decideGraduationPlan } from '../src/api/graduationPlans';
import { getAcademicHistory } from '../src/api/academicHistory';
import { serverError } from './helpers/graduationPlanPage';

// REQ-113: the Coordinator confirms ONE decision (accept or reject) for a submitted plan with a required response note.
// The dialog shows the plan summary it receives, says what the decision does, and sends { decision, responseNote }. The
// server rules are tested in server/tests/graduation-plan-decisions.test.js.

vi.mock('../src/api/graduationPlans', () => ({ decideGraduationPlan: vi.fn() }));
vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));

// The student's academic history: where the dialog finds each course's name, credit hours, prerequisites and status.
const HISTORY = {
  completedCourses: [{ courseCode: 'CSEN 6733', courseName: 'Robotics', creditHours: 4 }],
  currentCourses: [],
  remainingCourses: [
    {
      code: 'CSEN 6722',
      name: 'Computer Vision',
      creditHours: 7,
      prerequisites: ['CSEN 6721'],
      status: 'not_taken',
    },
    { code: 'CSEN 6752', name: 'Seminar', creditHours: 4, prerequisites: [], status: 'failed' },
  ],
};

const TERMS = [
  {
    order: 1,
    season: 'Spring',
    semester: 10,
    courseCodes: ['CSEN 6722', 'CSEN 6733'],
    creditHours: 11,
  },
  { order: 2, season: 'Summer', semester: 10, courseCodes: ['CSEN 6752'], creditHours: 4 },
];

const baseProps = () => ({
  open: true,
  decision: 'accepted',
  planId: 'p1',
  studentName: 'Tamer Wahba',
  studentId: '67-40002',
  advisorName: 'Hana Adel',
  terms: TERMS,
  onClose: vi.fn(),
  onDecided: vi.fn(),
});

const renderDialog = (props = {}) => {
  const all = { ...baseProps(), ...props };
  const view = render(
    <NotifyProvider>
      <DecideGraduationPlanDialog {...all} />
    </NotifyProvider>,
  );
  return { ...view, props: all };
};

const note = (text) =>
  fireEvent.change(screen.getByLabelText(/Response note/), { target: { value: text } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const dialog = () => screen.getByRole('dialog');

beforeEach(() => {
  vi.resetAllMocks();
  getAcademicHistory.mockResolvedValue(HISTORY);
});

// The cells of one course row, found by its code inside one term card.
const rowCells = (card, code) =>
  [...within(card).getByText(code).closest('tr').querySelectorAll('td')].map(
    (cell) => cell.textContent,
  );

describe('the summary of the plan', () => {
  it('shows the student, the advisor, and a card for each term with its season, courses and credit hours', async () => {
    renderDialog();

    expect(screen.getByText('Tamer Wahba (67-40002)')).toBeTruthy();
    expect(screen.getByText('Hana Adel')).toBeTruthy();
    const term1 = screen.getByRole('article', { name: 'Term 1' });
    expect(within(term1).getByText('Term 1')).toBeTruthy();
    expect(within(term1).getByText('Spring 10')).toBeTruthy();
    expect(within(term1).getByText('2 courses · 11 credit hours')).toBeTruthy();
    const term2 = screen.getByRole('article', { name: 'Term 2' });
    expect(within(term2).getByText('Summer 10')).toBeTruthy();
    expect(within(term2).getByText('1 course · 4 credit hours')).toBeTruthy();
    // The plan being decided is a submitted one.
    expect(screen.getByText('Submitted')).toBeTruthy();
    expect(getAcademicHistory).toHaveBeenCalledWith('67-40002');

    // Each course: code, name, prerequisites, status and credit hours, from the student's academic history.
    expect(await within(term1).findByText('Computer Vision')).toBeTruthy();
    expect(rowCells(term1, 'CSEN 6722')).toEqual([
      'CSEN 6722',
      'Computer Vision',
      'CSEN 6721',
      'Not taken',
      '7',
    ]);
    // A course passed since the plan was submitted shows as Passed.
    expect(rowCells(term1, 'CSEN 6733')).toEqual(['CSEN 6733', 'Robotics', '-', 'Passed', '4']);
    expect(rowCells(term2, 'CSEN 6752')).toEqual(['CSEN 6752', 'Seminar', '-', 'Failed', '4']);
  });

  it('shows the course codes with dashes when the course details cannot be loaded, and can try again', async () => {
    getAcademicHistory.mockRejectedValueOnce(serverError('Student not found', 404));
    renderDialog();

    expect(await screen.findByText('Could not load the course details')).toBeTruthy();
    const term1 = screen.getByRole('article', { name: 'Term 1' });
    expect(rowCells(term1, 'CSEN 6722')).toEqual(['CSEN 6722', '-', '-', '-', '-']);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await within(term1).findByText('Computer Vision')).toBeTruthy();
    expect(screen.queryByText('Could not load the course details')).toBeNull();
    expect(getAcademicHistory).toHaveBeenCalledTimes(2);
  });

  it('says what is not known with a dash, and shows an empty state for a plan with no terms', () => {
    renderDialog({
      studentName: undefined,
      studentId: undefined,
      advisorName: undefined,
      terms: undefined,
    });

    expect(screen.getByText('- (-)')).toBeTruthy();
    expect(screen.getByText('No terms in this plan')).toBeTruthy();
    // Without a student ID there is nothing to look up.
    expect(getAcademicHistory).not.toHaveBeenCalled();
  });

  it('counts a term that has no courses or hours as zero', () => {
    renderDialog({ terms: [{ order: 1, season: 'Winter', semester: 11 }] });
    const term1 = screen.getByRole('article', { name: 'Term 1' });
    expect(within(term1).getByText('Winter 11')).toBeTruthy();
    expect(within(term1).getByText('0 courses · 0 credit hours')).toBeTruthy();
  });
});

describe('one decision per dialog', () => {
  it('"accepted": titled "Accept graduation plan", says it is final, with Accept and Cancel', () => {
    renderDialog({ decision: 'accepted' });
    expect(screen.getByText('Accept graduation plan')).toBeTruthy();
    expect(screen.getByText(/Accepting is final/)).toBeTruthy();
    expect(screen.queryByText(/checked again on the student's record/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('"rejected": titled "Reject graduation plan", says the plan goes back to its advisor, with Reject and Cancel', () => {
    renderDialog({ decision: 'rejected' });
    expect(screen.getByText('Reject graduation plan')).toBeTruthy();
    expect(screen.getByText(/goes back to Hana Adel as a private draft/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('keeps looking the same while it closes: the page clears the decision when it closes the dialog', () => {
    const { rerender, props } = renderDialog({ decision: 'accepted' });
    rerender(
      <NotifyProvider>
        <DecideGraduationPlanDialog {...props} open={false} decision={undefined} />
      </NotifyProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Reject', hidden: true })).toBeNull();
    expect(screen.queryByText('Decide graduation plan')).toBeNull();
  });

  it('follows a new decision when the dialog is opened again for the other one', () => {
    const { rerender, props } = renderDialog({ decision: 'accepted' });
    rerender(
      <NotifyProvider>
        <DecideGraduationPlanDialog {...props} decision="rejected" />
      </NotifyProvider>,
    );
    expect(screen.getByText('Reject graduation plan')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });
});

describe('the response note', () => {
  it.each([
    ['accepted', 'Accept'],
    ['rejected', 'Reject'],
  ])('%s needs a response note: nothing is sent without one', (decision, button) => {
    renderDialog({ decision });
    press(button);

    expect(screen.getByText('Write a response note before you continue')).toBeTruthy();
    expect(decideGraduationPlan).not.toHaveBeenCalled();
  });

  it('does not accept a note of only spaces', () => {
    renderDialog();
    note('    ');
    press('Accept');

    expect(screen.getByText('Write a response note before you continue')).toBeTruthy();
    expect(decideGraduationPlan).not.toHaveBeenCalled();
  });

  it('removes the message once a decision is sent with a note', async () => {
    decideGraduationPlan.mockResolvedValue({ status: 'accepted' });
    renderDialog();
    press('Accept');
    note('The plan is complete.');
    press('Accept');

    await waitFor(() =>
      expect(screen.queryByText('Write a response note before you continue')).toBeNull(),
    );
  });
});

describe('sending the decision', () => {
  it('Accept sends the plan id, the decision accepted and the trimmed note, says so, clears the note and calls onDecided with the plan', async () => {
    const decided = { _id: 'p1', status: 'accepted' };
    decideGraduationPlan.mockResolvedValue(decided);
    const { props } = renderDialog();
    note('  The plan is complete.  ');
    press('Accept');

    expect(await screen.findByText('Graduation plan accepted.')).toBeTruthy();
    expect(decideGraduationPlan).toHaveBeenCalledTimes(1);
    expect(decideGraduationPlan).toHaveBeenCalledWith('p1', {
      decision: 'accepted',
      responseNote: 'The plan is complete.',
    });
    expect(props.onDecided).toHaveBeenCalledWith(decided);
    expect(screen.getByLabelText(/Response note/).value).toBe('');
  });

  it('Reject sends the decision rejected and says the plan is back to draft', async () => {
    decideGraduationPlan.mockResolvedValue({ _id: 'p1', status: 'draft' });
    const { props } = renderDialog({ decision: 'rejected' });
    note('Place CSEN 6733 earlier.');
    press('Reject');

    expect(await screen.findByText(/Graduation plan rejected. It is back to draft/)).toBeTruthy();
    expect(decideGraduationPlan).toHaveBeenCalledWith('p1', {
      decision: 'rejected',
      responseNote: 'Place CSEN 6733 earlier.',
    });
    expect(props.onDecided).toHaveBeenCalledWith({ _id: 'p1', status: 'draft' });
  });

  it('works for a page that gives no onDecided', async () => {
    decideGraduationPlan.mockResolvedValue({ status: 'accepted' });
    renderDialog({ onDecided: undefined });
    note('Ok.');
    press('Accept');

    expect(await screen.findByText('Graduation plan accepted.')).toBeTruthy();
  });

  it('disables Cancel while the decision is being sent, and it is sent only once', async () => {
    let finish;
    decideGraduationPlan.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderDialog();
    note('Ok.');
    press('Accept');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(true));
    press('Accept');
    expect(decideGraduationPlan).toHaveBeenCalledTimes(1);

    finish({ status: 'accepted' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(false),
    );
  });
});

describe('the server refuses a decision', () => {
  const NO_LONGER_VALID =
    "This plan no longer fits the student's record, so it cannot be accepted. Reject it so the advisor can correct it: CSEN 6752 is not offered in Summer";

  it('shows the message of the accept 409 in the dialog and as a message, and keeps the note and the dialog', async () => {
    decideGraduationPlan.mockRejectedValueOnce(serverError(NO_LONGER_VALID, 409));
    const { props } = renderDialog();
    note('Ok.');
    press('Accept');

    expect(await within(dialog()).findByText(NO_LONGER_VALID)).toBeTruthy();
    // In the dialog and in the snackbar.
    expect(screen.getAllByText(NO_LONGER_VALID)).toHaveLength(2);
    expect(props.onDecided).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Response note/).value).toBe('Ok.');
    expect(screen.queryByText(/Graduation plan accepted/)).toBeNull();
  });

  it.each([
    [409, 'A graduation plan for this student was already accepted'],
    [409, 'Only a submitted graduation plan can be decided'],
    [404, 'Graduation plan not found'],
    [403, 'Only a Coordinator can decide a graduation plan'],
    [400, 'Write a response note'],
  ])('shows the message of a %s answer', async (status, message) => {
    decideGraduationPlan.mockRejectedValue(serverError(message, status));
    const { props } = renderDialog({ decision: 'rejected' });
    note('Ok.');
    press('Reject');

    expect(await within(dialog()).findByText(message)).toBeTruthy();
    expect(props.onDecided).not.toHaveBeenCalled();
    expect(dialog()).toBeTruthy();
  });
});

describe('Cancel', () => {
  it('calls onClose, sends nothing and empties the note and the messages', () => {
    const { props } = renderDialog();
    press('Accept'); // shows the "write a note" message
    note('Something I typed.');
    press('Cancel');

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(decideGraduationPlan).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Response note/).value).toBe('');
    expect(screen.queryByText('Write a response note before you continue')).toBeNull();
  });

  it('also empties an error message from the server', async () => {
    const message = 'Only a submitted graduation plan can be decided';
    decideGraduationPlan.mockRejectedValue(serverError(message, 409));
    renderDialog();
    note('Ok.');
    press('Accept');
    await within(dialog()).findByText(message);
    press('Cancel');

    await waitFor(() => expect(within(dialog()).queryByText(message)).toBeNull());
  });

  it('is closed by the Escape key through onClose', () => {
    const { props } = renderDialog();
    fireEvent.keyDown(within(dialog()).getByLabelText(/Response note/), { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalled();
  });
});
