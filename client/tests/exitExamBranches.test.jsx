import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ExitExamReviewsPage from '../src/pages/exitExamReviews/ExitExamReviewsPage';
import RequestExitExamDialog from '../src/pages/advisingStudents/RequestExitExamDialog';
import { NotifyProvider } from '../src/ui';
import { getAcademicHistory } from '../src/api/academicHistory';
import { requestExitExam } from '../src/api/graduationPlans';
import { decideExitExamReview, listExitExamReviews } from '../src/api/exitExamReviews';

// REQ-108 and REQ-109: the branches the other exit exam page tests do not reach: requests whose student, advisor or dates
// are missing, and the request dialog for a student with no name or a page that gives no onRequested.

vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({ requestExitExam: vi.fn() }));
vi.mock('../src/api/exitExamReviews', () => ({
  listExitExamReviews: vi.fn(),
  decideExitExamReview: vi.fn(),
}));

const bare = (id, status, extra = {}) => ({
  id,
  status,
  courseCode: 'CSEN 6711',
  reason: 'Failed once.',
  responseNote: '',
  decidedAt: null,
  decidedBy: null,
  createdAt: null,
  student: null,
  advisor: null,
  ...extra,
});

const renderReviews = () =>
  render(
    <MemoryRouter initialEntries={['/exit-exam-reviews']}>
      <NotifyProvider>
        <ExitExamReviewsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.resetAllMocks();
});

describe('requests with missing data on the Coordinator page (REQ-109)', () => {
  it('shows a dash for the student, the advisor and the date that are missing', async () => {
    listExitExamReviews.mockResolvedValue({
      items: [bare('r1', 'pending')],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    renderReviews();

    expect(await screen.findByText('- (-)')).toBeTruthy();
    const row = screen.getAllByRole('row')[1];
    // The advisor and the requested date are both dashes.
    expect(within(row).getAllByText('-').length).toBeGreaterThanOrEqual(2);
  });

  it('opens a pending request with a missing student and advisor, and still decides it', async () => {
    listExitExamReviews.mockResolvedValue({
      items: [bare('r1', 'pending')],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    decideExitExamReview.mockResolvedValue({});
    renderReviews();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText('- (-)')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: 'Ok.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(decideExitExamReview).toHaveBeenCalledWith('r1', {
        decision: 'approved',
        responseNote: 'Ok.',
      }),
    );
  });

  it('shows dashes for a decided request with no note, no Coordinator and no time', async () => {
    listExitExamReviews.mockResolvedValue({
      items: [bare('r2', 'rejected')],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    renderReviews();
    fireEvent.click(await screen.findByRole('button', { name: 'View' }));
    const dialog = await screen.findByRole('dialog');

    // Student, advisor, requested time, response note, decided by and decided time: all unknown.
    expect(within(dialog).getAllByText('-').length).toBeGreaterThanOrEqual(5);
    expect(within(dialog).getByText('Response note')).toBeTruthy();
    expect(within(dialog).getByText('Decided by')).toBeTruthy();
    expect(within(dialog).getByText('Decided')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('opens the request when the row itself is clicked, not only its button', async () => {
    listExitExamReviews.mockResolvedValue({
      items: [bare('r1', 'pending')],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    renderReviews();
    fireEvent.click(await screen.findByText('Failed once.'));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Review exit exam request')).toBeTruthy();
  });

  it('shows a dash for a student with no name or no student ID', async () => {
    listExitExamReviews.mockResolvedValue({
      items: [
        bare('r3', 'pending', {
          student: { id: 's1', studentId: '64-10001' },
          advisor: { id: 'a1' },
        }),
      ],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    renderReviews();
    expect(await screen.findByText('- (64-10001)')).toBeTruthy();
  });
});

describe('the request dialog on the Advising Student page (REQ-108)', () => {
  const FAILED = {
    code: 'CSEN 6711',
    name: 'Software Testing',
    creditHours: 4,
    prerequisites: [],
    offeringSeasons: ['Winter'],
    status: 'failed',
  };

  const renderDialog = (props = {}) =>
    render(
      <NotifyProvider>
        <RequestExitExamDialog
          open
          studentId="64-10001"
          onClose={vi.fn()}
          onRequested={vi.fn()}
          {...props}
        />
      </NotifyProvider>,
    );

  it('speaks of "the student" when the academic history has no student name', async () => {
    getAcademicHistory.mockResolvedValue({ remainingCourses: [FAILED] });
    renderDialog();
    expect(
      await screen.findByText(/Choose one failed course of the student and say why/),
    ).toBeTruthy();
  });

  it('says "This student has no remaining failed course" when there is no name and nothing failed', async () => {
    getAcademicHistory.mockResolvedValue({
      remainingCourses: [{ ...FAILED, status: 'not_taken' }],
    });
    renderDialog();
    expect(await screen.findByText(/^This student has no remaining failed course/)).toBeTruthy();
  });

  it('copes with an academic history that has no list of remaining courses', async () => {
    getAcademicHistory.mockResolvedValue({ student: { fullName: 'Ahmed Hassan' } });
    renderDialog();
    expect(await screen.findByText(/^Ahmed Hassan has no remaining failed course/)).toBeTruthy();
  });

  it('works for a page that gives no onRequested', async () => {
    getAcademicHistory.mockResolvedValue({ remainingCourses: [FAILED] });
    requestExitExam.mockResolvedValue({ _id: 'r1', courseCode: 'CSEN 6711', status: 'pending' });
    renderDialog({ onRequested: undefined });
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(await within(dialog).findByRole('combobox', { name: /Failed course/ }));
    fireEvent.click(screen.getByRole('option', { name: /CSEN 6711/ }));
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: 'Failed once.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText(/Exit exam requested for CSEN 6711/)).toBeTruthy();
  });

  it('asks for nothing while it is closed', () => {
    renderDialog({ open: false });
    expect(getAcademicHistory).not.toHaveBeenCalled();
  });
});
