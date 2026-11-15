import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DecideGraduationPlanDialog from '../src/pages/graduationPlans/DecideGraduationPlanDialog';
import { NotifyProvider } from '../src/ui';
import { decideGraduationPlan } from '../src/api/graduationPlans';
import { serverError } from './helpers/graduationPlanPage';

// REQ-113: the Coordinator accepts or rejects a submitted plan with a required response note. The dialog shows the plan
// summary it receives and sends { decision, responseNote }. The server rules are tested in
// server/tests/graduation-plan-decisions.test.js.

vi.mock('../src/api/graduationPlans', () => ({ decideGraduationPlan: vi.fn() }));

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

beforeEach(() => {
  vi.resetAllMocks();
});

describe('the summary of the plan', () => {
  it('shows the student, the advisor, the totals and a row for each term', () => {
    renderDialog();

    expect(screen.getByText('Tamer Wahba (67-40002)')).toBeTruthy();
    expect(screen.getByText('Hana Adel')).toBeTruthy();
    expect(screen.getByText('Term 1')).toBeTruthy();
    expect(screen.getByText('Spring 10')).toBeTruthy();
    expect(screen.getByText('CSEN 6722, CSEN 6733')).toBeTruthy();
    expect(screen.getByText('Term 2')).toBeTruthy();
    expect(screen.getByText('Summer 10')).toBeTruthy();
    // 2 terms, 3 courses and 15 credit hours in total.
    const totals = screen.getAllByText(/^(2|3|15)$/).map((node) => node.textContent);
    expect(totals).toEqual(expect.arrayContaining(['2', '3', '15']));
    // The plan being decided is a submitted one.
    expect(screen.getByText('Submitted')).toBeTruthy();
  });

  it('says what is not known with a dash, and shows an empty table for a plan with no terms', () => {
    renderDialog({
      studentName: undefined,
      studentId: undefined,
      advisorName: undefined,
      terms: undefined,
    });

    expect(screen.getByText('- (-)')).toBeTruthy();
    expect(screen.getByText('No terms in this plan')).toBeTruthy();
  });

  it('counts a term that has no courses or hours as zero', () => {
    renderDialog({ terms: [{ order: 1, season: 'Winter', semester: 11 }] });
    expect(screen.getByText('Winter 11')).toBeTruthy();
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(2);
  });
});

describe('the buttons', () => {
  it('shows Accept, Reject and Cancel, titled "Decide graduation plan", when no decision is given', () => {
    renderDialog();
    expect(screen.getByText('Decide graduation plan')).toBeTruthy();
    for (const name of ['Accept', 'Reject', 'Cancel']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('with decision "accepted" it is titled "Accept graduation plan" and only Accept is shown', () => {
    renderDialog({ decision: 'accepted' });
    expect(screen.getByText('Accept graduation plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('with decision "rejected" it is titled "Reject graduation plan" and only Reject is shown', () => {
    renderDialog({ decision: 'rejected' });
    expect(screen.getByText('Reject graduation plan')).toBeTruthy();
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

    // Still the "Accept" dialog, never both buttons for a moment.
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
  it.each(['Accept', 'Reject'])(
    '%s needs a response note: nothing is sent without one',
    (button) => {
      renderDialog();
      press(button);

      expect(screen.getByText('Write a response note before you continue')).toBeTruthy();
      expect(decideGraduationPlan).not.toHaveBeenCalled();
    },
  );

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
    const { props } = renderDialog();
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

  it('the single button of a one-decision dialog sends its decision', async () => {
    decideGraduationPlan.mockResolvedValue({ status: 'draft' });
    renderDialog({ decision: 'rejected' });
    note('No.');
    press('Reject');

    await waitFor(() =>
      expect(decideGraduationPlan).toHaveBeenCalledWith('p1', {
        decision: 'rejected',
        responseNote: 'No.',
      }),
    );
  });

  it('disables the buttons while the decision is being sent, so it cannot be sent twice', async () => {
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
    expect(screen.getByRole('button', { name: 'Reject' }).disabled).toBe(true);
    expect(decideGraduationPlan).toHaveBeenCalledTimes(1);

    finish({ status: 'accepted' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Reject' }).disabled).toBe(false),
    );
  });
});

describe('the server refuses a decision', () => {
  const ACCEPTED = 'A graduation plan for this student was already accepted';

  it('shows the message of the accept 409, keeps the note and the dialog, and the plan can still be rejected', async () => {
    decideGraduationPlan.mockRejectedValueOnce(serverError(ACCEPTED, 409));
    const { props } = renderDialog();
    note('Ok.');
    press('Accept');

    expect(await screen.findByText(ACCEPTED)).toBeTruthy();
    expect(props.onDecided).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Response note/).value).toBe('Ok.');
    expect(screen.queryByText(/Graduation plan accepted/)).toBeNull();

    // Reject is still possible, and it clears the message.
    decideGraduationPlan.mockResolvedValueOnce({ status: 'draft' });
    press('Reject');
    expect(await screen.findByText(/Graduation plan rejected/)).toBeTruthy();
    expect(decideGraduationPlan).toHaveBeenLastCalledWith('p1', {
      decision: 'rejected',
      responseNote: 'Ok.',
    });
    await waitFor(() => expect(screen.queryByText(ACCEPTED)).toBeNull());
  });

  it.each([
    [409, 'Only a submitted graduation plan can be decided'],
    [404, 'Graduation plan not found'],
    [403, 'Only a Coordinator can decide a graduation plan'],
    [400, 'Write a response note'],
  ])('shows the message of a %s answer', async (status, message) => {
    decideGraduationPlan.mockRejectedValue(serverError(message, status));
    const { props } = renderDialog();
    note('Ok.');
    press('Reject');

    expect(await screen.findByText(message)).toBeTruthy();
    expect(props.onDecided).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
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
    decideGraduationPlan.mockRejectedValue(
      serverError('Only a submitted graduation plan can be decided', 409),
    );
    renderDialog();
    note('Ok.');
    press('Accept');
    await screen.findByText('Only a submitted graduation plan can be decided');
    press('Cancel');

    await waitFor(() =>
      expect(screen.queryByText('Only a submitted graduation plan can be decided')).toBeNull(),
    );
  });

  it('is closed by the Escape key through onClose', () => {
    const { props } = renderDialog();
    fireEvent.keyDown(within(screen.getByRole('dialog')).getByLabelText(/Response note/), {
      key: 'Escape',
    });
    expect(props.onClose).toHaveBeenCalled();
  });
});
