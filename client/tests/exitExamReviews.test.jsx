import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import dayjs from 'dayjs';
import ExitExamReviewsPage from '../src/pages/exitExamReviews/ExitExamReviewsPage';
import { NotifyProvider } from '../src/ui';
import navItems from '../src/layouts/navItems';
import { ROLES } from '../src/utils/constants';
import { decideExitExamReview, listExitExamReviews } from '../src/api/exitExamReviews';
import { serverError } from './helpers/graduationPlanPage';

// REQ-109: the Coordinator lists the exit exam requests (pending first), filters them by status, and approves or rejects
// each pending one with a required response note: the Approve or Reject button of the row opens a dialog that says what
// the decision does and asks for the note. A decided request shows its decision in the table. The server rules are
// tested in server/tests/exit-exam-reviews.test.js.

vi.mock('../src/api/exitExamReviews', () => ({
  listExitExamReviews: vi.fn(),
  decideExitExamReview: vi.fn(),
}));

const item = (id, status, name, extra = {}) => ({
  id,
  status,
  courseCode: 'CSEN 6711',
  reason: `Reason of ${name}.`,
  responseNote: '',
  decidedAt: null,
  decidedBy: null,
  createdAt: '2026-11-05T10:00:00.000Z',
  student: { id: `s-${id}`, studentId: '64-10001', fullName: name },
  advisor: { id: 'a1', fullName: 'Hana Adel' },
  ...extra,
});

// The server answers pending first, then the decided ones.
const PAGE = {
  items: [
    item('r1', 'pending', 'Ahmed Hassan'),
    item('r2', 'pending', 'Mona Samy'),
    item('r3', 'approved', 'Omar Nabil', {
      responseNote: 'The course cannot be placed.',
      decidedBy: { id: 'c1', fullName: 'Dr Coordinator' },
      decidedAt: '2026-11-06T09:30:00.000Z',
    }),
    item('r4', 'rejected', 'Dalia Hosny', {
      responseNote: 'Place the course in a term.',
      decidedBy: { id: 'c1', fullName: 'Dr Coordinator' },
      decidedAt: '2026-11-07T09:30:00.000Z',
    }),
  ],
  meta: { page: 1, limit: 20, total: 4, pages: 1 },
};

const renderPage = (url = '/exit-exam-reviews') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <NotifyProvider>
        <ExitExamReviewsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

// The rows of the table, without the header. `hidden` is on because the page behind an open dialog is hidden from the
// accessibility tree.
const rowsOf = () => screen.getAllByRole('row', { hidden: true }).slice(1);

// Opens the dialog of one decision from the button of a row (the first pending row by default).
// The table shows the student name and the student ID on two lines, so the name is found on its own.
const openDecision = async (button, rowIndex = 0) => {
  renderPage();
  await screen.findByText('Ahmed Hassan');
  fireEvent.click(within(rowsOf()[rowIndex]).getByRole('button', { name: button }));
  return screen.findByRole('dialog');
};

const noteIn = (dialog, text) =>
  fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: text } });

beforeEach(() => {
  vi.resetAllMocks();
  listExitExamReviews.mockResolvedValue(PAGE);
});

describe('the list', () => {
  it('shows the requests in the order the server sends them: pending first, then the decided ones', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan');

    const names = rowsOf().map((row) => row.textContent);
    expect(names[0]).toContain('Ahmed Hassan');
    expect(names[1]).toContain('Mona Samy');
    expect(names[2]).toContain('Omar Nabil');
    expect(names[3]).toContain('Dalia Hosny');
    expect(within(rowsOf()[0]).getByText('Pending')).toBeTruthy();
    expect(within(rowsOf()[2]).getByText('Approved')).toBeTruthy();
    expect(within(rowsOf()[3]).getByText('Rejected')).toBeTruthy();
  });

  it('shows the student, advisor, course, reason, status and date of each request', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan');

    const row = rowsOf()[0];
    expect(within(row).getByText('64-10001')).toBeTruthy();
    expect(within(row).getByText('Hana Adel')).toBeTruthy();
    expect(within(row).getByText('CSEN 6711')).toBeTruthy();
    expect(within(row).getByText('Reason of Ahmed Hassan.')).toBeTruthy();
    expect(
      within(row).getByText(dayjs('2026-11-05T10:00:00.000Z').format('D MMM YYYY')),
    ).toBeTruthy();
  });

  it('has Approve and Reject on each pending request, and no button on a decided one', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan');

    for (const row of rowsOf().slice(0, 2)) {
      expect(within(row).getByRole('button', { name: 'Approve' })).toBeTruthy();
      expect(within(row).getByRole('button', { name: 'Reject' })).toBeTruthy();
    }
    for (const row of rowsOf().slice(2)) {
      expect(within(row).queryByRole('button')).toBeNull();
    }
  });

  it('shows the decision of a decided request: who decided and when, with the note under it', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan');

    const decided = dayjs('2026-11-06T09:30:00.000Z').format('D MMM YYYY');
    expect(within(rowsOf()[2]).getByText(`Dr Coordinator · ${decided}`)).toBeTruthy();
    expect(within(rowsOf()[2]).getByText('The course cannot be placed.')).toBeTruthy();
    expect(within(rowsOf()[3]).getByText('Place the course in a term.')).toBeTruthy();
  });

  it('asks for the first page with no status at first', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan');
    expect(listExitExamReviews).toHaveBeenCalledWith({ page: 1, status: undefined });
  });

  it('says there is nothing to review when there is no request', async () => {
    listExitExamReviews.mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderPage();
    expect(await screen.findByText('No exit exam requests')).toBeTruthy();
  });

  it('shows the error with a retry when the list cannot be loaded', async () => {
    listExitExamReviews.mockRejectedValueOnce(serverError('The list is not available', 500));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(listExitExamReviews).toHaveBeenCalledTimes(2);
  });
});

describe('the status filter', () => {
  it('asks the server for the chosen status', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
    listExitExamReviews.mockResolvedValue({
      items: [PAGE.items[2]],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    fireEvent.click(screen.getByRole('option', { name: 'Approved' }));

    await waitFor(() =>
      expect(listExitExamReviews).toHaveBeenLastCalledWith({ page: 1, status: 'approved' }),
    );
    expect(await screen.findByText('Omar Nabil')).toBeTruthy();
    expect(screen.queryByText('Ahmed Hassan')).toBeNull();
  });

  it('reads the status from the URL, and offers All, Pending, Approved and Rejected', async () => {
    renderPage('/exit-exam-reviews?status=rejected');
    await screen.findByText('Ahmed Hassan');
    expect(listExitExamReviews).toHaveBeenCalledWith({ page: 1, status: 'rejected' });

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
    for (const name of ['All', 'Pending', 'Approved', 'Rejected']) {
      expect(screen.getByRole('option', { name })).toBeTruthy();
    }
  });

  it('says no request matches when the filter finds nothing', async () => {
    listExitExamReviews.mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderPage('/exit-exam-reviews?status=approved');
    expect(await screen.findByText('No requests match this filter')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy();
  });
});

describe('confirming a decision', () => {
  it('Approve opens "Approve exit exam request": what approving does, the request, a note, Approve and Cancel', async () => {
    const dialog = await openDecision('Approve');

    expect(within(dialog).getByText('Approve exit exam request')).toBeTruthy();
    expect(within(dialog).getByText(/Approving is final/)).toBeTruthy();
    expect(within(dialog).getByText(/only one approved exit exam/)).toBeTruthy();
    expect(within(dialog).getByText('Ahmed Hassan (64-10001)')).toBeTruthy();
    expect(within(dialog).getByText('CSEN 6711')).toBeTruthy();
    expect(within(dialog).getByText('Reason of Ahmed Hassan.')).toBeTruthy();
    expect(within(dialog).getByLabelText(/Response note/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('Reject opens "Reject exit exam request": the advisor must place the course, with Reject and Cancel', async () => {
    const dialog = await openDecision('Reject');

    expect(within(dialog).getByText('Reject exit exam request')).toBeTruthy();
    expect(within(dialog).getByText(/Rejecting is final/)).toBeTruthy();
    expect(within(dialog).getByText(/must place CSEN 6711 in a term/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Reject' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it.each(['Approve', 'Reject'])(
    '%s needs a response note: nothing is sent without one',
    async (button) => {
      const dialog = await openDecision(button);
      fireEvent.click(within(dialog).getByRole('button', { name: button }));

      expect(
        await within(dialog).findByText('Write a response note before you continue'),
      ).toBeTruthy();
      expect(decideExitExamReview).not.toHaveBeenCalled();
    },
  );

  it('does not accept a response note of only spaces', async () => {
    const dialog = await openDecision('Approve');
    noteIn(dialog, '   ');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(
      await within(dialog).findByText('Write a response note before you continue'),
    ).toBeTruthy();
    expect(decideExitExamReview).not.toHaveBeenCalled();
  });

  it('Cancel closes it and sends nothing', async () => {
    const dialog = await openDecision('Reject');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(decideExitExamReview).not.toHaveBeenCalled();
  });

  it('Approve sends the id, the decision approved and the trimmed note, then says so and refreshes the list', async () => {
    decideExitExamReview.mockResolvedValue({ ...PAGE.items[0], status: 'approved' });
    const dialog = await openDecision('Approve');
    noteIn(dialog, '  The course cannot be placed.  ');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await screen.findByText(/Exit exam approved/)).toBeTruthy();
    expect(decideExitExamReview).toHaveBeenCalledTimes(1);
    expect(decideExitExamReview).toHaveBeenCalledWith('r1', {
      decision: 'approved',
      responseNote: 'The course cannot be placed.',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The list is asked again after the decision.
    await waitFor(() => expect(listExitExamReviews).toHaveBeenCalledTimes(2));
  });

  it('Reject sends the id, the decision rejected and the note, then says so and refreshes the list', async () => {
    decideExitExamReview.mockResolvedValue({ ...PAGE.items[0], status: 'rejected' });
    const dialog = await openDecision('Reject');
    noteIn(dialog, 'Place the course in a term.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText(/Exit exam rejected/)).toBeTruthy();
    expect(decideExitExamReview).toHaveBeenCalledWith('r1', {
      decision: 'rejected',
      responseNote: 'Place the course in a term.',
    });
    await waitFor(() => expect(listExitExamReviews).toHaveBeenCalledTimes(2));
  });

  it('decides the request of the row whose button was pressed', async () => {
    decideExitExamReview.mockResolvedValue({});
    const dialog = await openDecision('Approve', 1);
    expect(within(dialog).getByText('Mona Samy (64-10001)')).toBeTruthy();
    noteIn(dialog, 'Ok.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(decideExitExamReview).toHaveBeenCalledWith('r2', expect.anything()));
  });

  it('starts with an empty note each time it is opened', async () => {
    const dialog = await openDecision('Approve');
    noteIn(dialog, 'Typed and cancelled.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(within(rowsOf()[0]).getByRole('button', { name: 'Reject', hidden: true }));
    const again = await screen.findByRole('dialog');
    expect(within(again).getByLabelText(/Response note/).value).toBe('');
  });

  it('disables Cancel while the decision is being sent, and sends it only once', async () => {
    let finish;
    decideExitExamReview.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const dialog = await openDecision('Approve');
    noteIn(dialog, 'Ok.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).disabled).toBe(true),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(decideExitExamReview).toHaveBeenCalledTimes(1);

    finish({});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('the server refuses a decision', () => {
  const APPROVED = 'This student already has an approved exit exam';

  it('shows the message of the approve 409 in the dialog and as a message, and keeps the request pending', async () => {
    decideExitExamReview.mockRejectedValueOnce(serverError(APPROVED, 409));
    const dialog = await openDecision('Approve');
    noteIn(dialog, 'Ok.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await within(dialog).findByText(APPROVED)).toBeTruthy();
    // In the dialog and in the snackbar.
    expect(screen.getAllByText(APPROVED)).toHaveLength(2);
    // The dialog stays, the note is kept, the request is still pending, and the list was not asked again.
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(within(dialog).getByLabelText(/Response note/).value).toBe('Ok.');
    expect(listExitExamReviews).toHaveBeenCalledTimes(1);
    expect(within(rowsOf()[0]).getByText('Pending')).toBeTruthy();
  });

  it('after a refused approval, Cancel and Reject still decide the request', async () => {
    decideExitExamReview.mockRejectedValueOnce(serverError(APPROVED, 409));
    const dialog = await openDecision('Approve');
    noteIn(dialog, 'Ok.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await within(dialog).findByText(APPROVED);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    decideExitExamReview.mockResolvedValueOnce({});
    fireEvent.click(within(rowsOf()[0]).getByRole('button', { name: 'Reject' }));
    const reject = await screen.findByRole('dialog');
    noteIn(reject, 'Place it in a term.');
    fireEvent.click(within(reject).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText(/Exit exam rejected/)).toBeTruthy();
    expect(decideExitExamReview).toHaveBeenLastCalledWith('r1', {
      decision: 'rejected',
      responseNote: 'Place it in a term.',
    });
  });

  it.each([
    [409, 'This exit exam request was already decided'],
    [404, 'Exit exam request not found'],
    [403, 'Only a Coordinator can decide an exit exam request'],
    [400, 'Write a response note'],
  ])('shows the message of a %s answer', async (status, message) => {
    decideExitExamReview.mockRejectedValue(serverError(message, status));
    const dialog = await openDecision('Reject');
    noteIn(dialog, 'Ok.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(await within(dialog).findByText(message)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('the sidebar item', () => {
  const labelsFor = (role) =>
    navItems
      .filter((entry) => !entry.roles || entry.roles.includes(role))
      .map((entry) => entry.label);

  it('shows "Exit exam requests" to the Coordinator', () => {
    expect(labelsFor(ROLES.COORDINATOR)).toContain('Exit exam requests');
    expect(navItems.find((entry) => entry.label === 'Exit exam requests').path).toBe(
      '/exit-exam-reviews',
    );
  });

  it.each([ROLES.ADVISOR, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
    'does not show it to the %s role',
    (role) => {
      expect(labelsFor(role)).not.toContain('Exit exam requests');
    },
  );
});