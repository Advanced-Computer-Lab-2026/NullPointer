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
// each pending one with a required response note. The server rules are tested in server/tests/exit-exam-reviews.test.js.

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

const openFirstPending = async () => {
  renderPage();
  const [review] = await screen.findAllByRole('button', { name: 'Review' });
  fireEvent.click(review);
  return screen.findByRole('dialog');
};

beforeEach(() => {
  vi.resetAllMocks();
  listExitExamReviews.mockResolvedValue(PAGE);
});

describe('the list', () => {
  it('shows the requests in the order the server sends them: pending first, then the decided ones', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan (64-10001)');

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
    await screen.findByText('Ahmed Hassan (64-10001)');

    const row = rowsOf()[0];
    expect(within(row).getByText('Hana Adel')).toBeTruthy();
    expect(within(row).getByText('CSEN 6711')).toBeTruthy();
    expect(within(row).getByText('Reason of Ahmed Hassan.')).toBeTruthy();
    expect(
      within(row).getByText(dayjs('2026-11-05T10:00:00.000Z').format('D MMM YYYY')),
    ).toBeTruthy();
  });

  it('has a Review button for a pending request and a View button for a decided one', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan (64-10001)');

    expect(screen.getAllByRole('button', { name: 'Review' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'View' })).toHaveLength(2);
  });

  it('asks for the first page with no status at first', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan (64-10001)');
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

    expect(await screen.findByText('Ahmed Hassan (64-10001)')).toBeTruthy();
    expect(listExitExamReviews).toHaveBeenCalledTimes(2);
  });
});

describe('the status filter', () => {
  it('asks the server for the chosen status', async () => {
    renderPage();
    await screen.findByText('Ahmed Hassan (64-10001)');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
    listExitExamReviews.mockResolvedValue({
      items: [PAGE.items[2]],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    fireEvent.click(screen.getByRole('option', { name: 'Approved' }));

    await waitFor(() =>
      expect(listExitExamReviews).toHaveBeenLastCalledWith({ page: 1, status: 'approved' }),
    );
    expect(await screen.findByText('Omar Nabil (64-10001)')).toBeTruthy();
    expect(screen.queryByText('Ahmed Hassan (64-10001)')).toBeNull();
  });

  it('reads the status from the URL, and offers All, Pending, Approved and Rejected', async () => {
    renderPage('/exit-exam-reviews?status=rejected');
    await screen.findByText('Ahmed Hassan (64-10001)');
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

describe('deciding a pending request', () => {
  it('opens with the details of the request, a response note field, and Approve, Reject and Cancel', async () => {
    const dialog = await openFirstPending();

    expect(within(dialog).getByText('Review exit exam request')).toBeTruthy();
    expect(within(dialog).getByText('Ahmed Hassan (64-10001)')).toBeTruthy();
    expect(within(dialog).getByText('CSEN 6711')).toBeTruthy();
    expect(within(dialog).getByText('Reason of Ahmed Hassan.')).toBeTruthy();
    expect(within(dialog).getByLabelText(/Response note/)).toBeTruthy();
    for (const name of ['Approve', 'Reject', 'Cancel']) {
      expect(within(dialog).getByRole('button', { name })).toBeTruthy();
    }
  });

  it.each(['Approve', 'Reject'])(
    '%s needs a response note: nothing is sent without one',
    async (button) => {
      const dialog = await openFirstPending();
      fireEvent.click(within(dialog).getByRole('button', { name: button }));

      expect(
        await within(dialog).findByText('Write a response note before you continue'),
      ).toBeTruthy();
      expect(decideExitExamReview).not.toHaveBeenCalled();
    },
  );

  it('does not accept a response note of only spaces', async () => {
    const dialog = await openFirstPending();
    fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: '   ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(
      await within(dialog).findByText('Write a response note before you continue'),
    ).toBeTruthy();
    expect(decideExitExamReview).not.toHaveBeenCalled();
  });

  it('Cancel closes it and sends nothing', async () => {
    const dialog = await openFirstPending();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(decideExitExamReview).not.toHaveBeenCalled();
  });

  it('Approve sends the id, the decision approved and the trimmed note, then says so and refreshes the list', async () => {
    decideExitExamReview.mockResolvedValue({ ...PAGE.items[0], status: 'approved' });
    const dialog = await openFirstPending();
    fireEvent.change(within(dialog).getByLabelText(/Response note/), {
      target: { value: '  The course cannot be placed.  ' },
    });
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
    const dialog = await openFirstPending();
    fireEvent.change(within(dialog).getByLabelText(/Response note/), {
      target: { value: 'Place the course in a term.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText(/Exit exam rejected/)).toBeTruthy();
    expect(decideExitExamReview).toHaveBeenCalledWith('r1', {
      decision: 'rejected',
      responseNote: 'Place the course in a term.',
    });
    await waitFor(() => expect(listExitExamReviews).toHaveBeenCalledTimes(2));
  });

  it('opens the request of the row that was chosen', async () => {
    renderPage();
    const reviews = await screen.findAllByRole('button', { name: 'Review' });
    fireEvent.click(reviews[1]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: 'Ok.' } });
    decideExitExamReview.mockResolvedValue({});
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(decideExitExamReview).toHaveBeenCalledWith('r2', expect.anything()));
  });

  it('disables the buttons while the decision is being sent', async () => {
    let finish;
    decideExitExamReview.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const dialog = await openFirstPending();
    fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: 'Ok.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).disabled).toBe(true),
    );
    expect(within(dialog).getByRole('button', { name: 'Reject' }).disabled).toBe(true);
    expect(decideExitExamReview).toHaveBeenCalledTimes(1);

    finish({});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('the server refuses a decision', () => {
  const APPROVED = 'This student already has an approved exit exam';

  it('shows the message of the approve 409, keeps the request pending, and still lets the Coordinator reject it', async () => {
    decideExitExamReview.mockRejectedValueOnce(serverError(APPROVED, 409));
    const dialog = await openFirstPending();
    fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: 'Ok.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await within(dialog).findByText(APPROVED)).toBeTruthy();
    // The dialog stays, the note is kept, the request is still pending, and the list was not asked again.
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(within(dialog).getByLabelText(/Response note/).value).toBe('Ok.');
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(listExitExamReviews).toHaveBeenCalledTimes(1);
    expect(within(rowsOf()[0]).getByText('Pending')).toBeTruthy();
    expect(within(rowsOf()[0]).queryByText('Approved')).toBeNull();

    // Reject is still possible.
    decideExitExamReview.mockResolvedValueOnce({});
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText(/Exit exam rejected/)).toBeTruthy();
    expect(decideExitExamReview).toHaveBeenLastCalledWith('r1', {
      decision: 'rejected',
      responseNote: 'Ok.',
    });
  });

  it.each([
    [409, 'This exit exam request was already decided'],
    [404, 'Exit exam request not found'],
    [403, 'Only a Coordinator can decide an exit exam request'],
    [400, 'Write a response note'],
  ])('shows the message of a %s answer', async (status, message) => {
    decideExitExamReview.mockRejectedValue(serverError(message, status));
    const dialog = await openFirstPending();
    fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: 'Ok.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(await within(dialog).findByText(message)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('a decided request', () => {
  const openDecided = async (name) => {
    renderPage();
    const views = await screen.findAllByRole('button', { name: 'View' });
    fireEvent.click(views[name === 'approved' ? 0 : 1]);
    return screen.findByRole('dialog');
  };

  it('opens read-only with the decision, the note, who decided and when', async () => {
    const dialog = await openDecided('approved');

    expect(within(dialog).getByText('Exit exam request')).toBeTruthy();
    expect(within(dialog).getByText('Approved')).toBeTruthy();
    expect(within(dialog).getByText('The course cannot be placed.')).toBeTruthy();
    expect(within(dialog).getByText('Dr Coordinator')).toBeTruthy();
    // The time is shown in the viewer's own time zone.
    expect(
      within(dialog).getByText(dayjs('2026-11-06T09:30:00.000Z').format('D MMM YYYY, HH:mm')),
    ).toBeTruthy();
  });

  it('has no note field and no Approve or Reject button, only Close', async () => {
    const dialog = await openDecided('rejected');

    expect(within(dialog).getByText('Place the course in a term.')).toBeTruthy();
    expect(within(dialog).queryByLabelText(/Response note/)).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Reject' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(decideExitExamReview).not.toHaveBeenCalled();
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
