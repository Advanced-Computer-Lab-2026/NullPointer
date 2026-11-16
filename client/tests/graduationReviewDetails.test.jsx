import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../src/context/AuthContext';
import { NotifyProvider } from '../src/ui';
import GraduationReviewDetailsPage from '../src/pages/graduationReviews/GraduationReviewDetailsPage';
import { getGraduationReview } from '../src/api/graduationReviews';
import { decideGraduationPlan } from '../src/api/graduationPlans';
import { serverError } from './helpers/graduationPlanPage';

// REQ-113: the Accept and Reject buttons of the graduation plan details page. Only a Coordinator sees them, and only on
// a submitted plan. An accepted plan reloads; a rejected plan is a private draft again, so the page goes back to the
// list. The server rules are tested in server/tests/graduation-plan-decisions.test.js.

vi.mock('../src/api/graduationReviews', () => ({ getGraduationReview: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({ decideGraduationPlan: vi.fn() }));

const AT = '2026-11-12T10:00:00.000Z';

const submittedPlan = (extra = {}) => ({
  _id: 'p1',
  status: 'submitted',
  student: { studentId: '67-40002', user: { fullName: 'Tamer Wahba' } },
  advisor: { fullName: 'Hana Adel' },
  terms: [{ order: 1, season: 'Spring', semester: 10, courseCodes: ['CSEN 6722'], creditHours: 7 }],
  submittedAt: AT,
  updatedAt: AT,
  responseNote: '',
  decidedAt: null,
  history: [
    {
      status: 'draft',
      by: { fullName: 'Hana Adel' },
      at: '2026-11-11T10:00:00.000Z',
      note: 'Plan created',
    },
    { status: 'submitted', by: { fullName: 'Hana Adel' }, at: AT, note: 'Plan submitted' },
  ],
  ...extra,
});

const acceptedPlan = (extra = {}) =>
  submittedPlan({
    status: 'accepted',
    responseNote: 'The plan is complete.',
    decidedAt: '2026-11-13T09:30:00.000Z',
    history: [
      ...submittedPlan().history,
      {
        status: 'accepted',
        by: { fullName: 'Dr Coordinator' },
        at: '2026-11-13T09:30:00.000Z',
        note: 'The plan is complete.',
      },
    ],
    ...extra,
  });

const COORDINATOR = { id: 'c1', role: 'coordinator' };

const renderPage = (user = COORDINATOR) =>
  render(
    <AuthContext.Provider value={{ user }}>
      <NotifyProvider>
        <MemoryRouter initialEntries={['/graduation-reviews/p9']}>
          <Routes>
            <Route path="/graduation-reviews/:id" element={<GraduationReviewDetailsPage />} />
            <Route path="/graduation-reviews" element={<div>The graduation plans list</div>} />
          </Routes>
        </MemoryRouter>
      </NotifyProvider>
    </AuthContext.Provider>,
  );

const openDecision = async (name) => {
  fireEvent.click(await screen.findByRole('button', { name }));
  return screen.findByRole('dialog');
};

const writeNote = (dialog, text) =>
  fireEvent.change(within(dialog).getByLabelText(/Response note/), { target: { value: text } });

beforeEach(() => {
  vi.resetAllMocks();
  getGraduationReview.mockResolvedValue(submittedPlan());
});

describe('who sees the Accept and Reject buttons', () => {
  it('a Coordinator sees both on a submitted plan', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
  });

  it('an Advisor sees neither, even for a submitted plan', async () => {
    renderPage({ id: 'a1', role: 'advisor' });
    expect(await screen.findByText('Graduation plan of Tamer Wahba')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('nobody sees them when no user is logged in', async () => {
    renderPage(null);
    expect(await screen.findByText('Graduation plan of Tamer Wahba')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('a Coordinator sees neither on an accepted plan: the decision is final', async () => {
    getGraduationReview.mockResolvedValue(acceptedPlan());
    renderPage();
    expect(await screen.findByText('Graduation plan of Tamer Wahba')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('asks for the plan of the URL', async () => {
    renderPage();
    await screen.findByText('Graduation plan of Tamer Wahba');
    expect(getGraduationReview).toHaveBeenCalledWith('p9');
  });
});

describe('the decision of an accepted plan, read-only', () => {
  it('shows the response note, who accepted it and when', async () => {
    getGraduationReview.mockResolvedValue(acceptedPlan());
    renderPage();
    await screen.findByText('Graduation plan of Tamer Wahba');

    expect(screen.getAllByText('The plan is complete.').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Decided by')).toBeTruthy();
    expect(screen.getAllByText('Dr Coordinator').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Decided')).toBeTruthy();
    // The status chip of the plan and the one of the acceptance in the history.
    expect(screen.getAllByText('Accepted').length).toBeGreaterThanOrEqual(1);
  });

  it('shows a dash when the acceptance has no author in the history and no time', async () => {
    getGraduationReview.mockResolvedValue(
      acceptedPlan({
        decidedAt: null,
        history: [{ status: 'submitted', at: AT, note: 'Plan submitted' }],
      }),
    );
    renderPage();
    await screen.findByText('Graduation plan of Tamer Wahba');

    // "Decided by" and "Decided" both have a dash for a value.
    expect(screen.getByText('Decided by')).toBeTruthy();
    expect(screen.getByText('Decided')).toBeTruthy();
    expect(screen.getAllByText('-').length).toBeGreaterThanOrEqual(2);
  });

  it('does not show the decision fields for a submitted plan', async () => {
    renderPage();
    await screen.findByText('Graduation plan of Tamer Wahba');
    expect(screen.queryByText('Decided by')).toBeNull();
  });

  it('copes with a plan that has no history and no terms', async () => {
    getGraduationReview.mockResolvedValue(acceptedPlan({ history: undefined, terms: undefined }));
    renderPage();
    await screen.findByText('Graduation plan of Tamer Wahba');
    expect(screen.getByText('No terms planned')).toBeTruthy();
    expect(screen.getByText('No history yet')).toBeTruthy();
  });
});

describe('the title when the plan has little data', () => {
  it('uses the student ID when the student has no name', async () => {
    getGraduationReview.mockResolvedValue(submittedPlan({ student: { studentId: '67-40002' } }));
    renderPage();
    expect(await screen.findByText('Graduation plan of 67-40002')).toBeTruthy();
  });

  it('says "student" when there is neither', async () => {
    getGraduationReview.mockResolvedValue(submittedPlan({ student: null }));
    renderPage();
    expect(await screen.findByText('Graduation plan of student')).toBeTruthy();
  });
});

describe('accepting', () => {
  it('opens the dialog for Accept only, and sends the plan id, the decision and the note', async () => {
    decideGraduationPlan.mockResolvedValue(acceptedPlan());
    getGraduationReview
      .mockResolvedValueOnce(submittedPlan())
      .mockResolvedValueOnce(acceptedPlan());
    renderPage();
    const dialog = await openDecision('Accept');

    expect(within(dialog).getByText('Accept graduation plan')).toBeTruthy();
    expect(within(dialog).getByText('Tamer Wahba (67-40002)')).toBeTruthy();
    expect(within(dialog).getByText('Hana Adel')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Reject' })).toBeNull();
    writeNote(dialog, 'The plan is complete.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept' }));

    expect(await screen.findByText('Graduation plan accepted.')).toBeTruthy();
    expect(decideGraduationPlan).toHaveBeenCalledWith('p1', {
      decision: 'accepted',
      responseNote: 'The plan is complete.',
    });
  });

  it('reloads the plan and shows it accepted, with no buttons left', async () => {
    decideGraduationPlan.mockResolvedValue(acceptedPlan());
    getGraduationReview
      .mockResolvedValueOnce(submittedPlan())
      .mockResolvedValueOnce(acceptedPlan());
    renderPage();
    const dialog = await openDecision('Accept');
    writeNote(dialog, 'The plan is complete.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept' }));

    expect(await screen.findByText('Decided by')).toBeTruthy();
    expect(getGraduationReview).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText('Accepted').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByText('The graduation plans list')).toBeNull();
  });

  it('shows the message of the accept 409 in the dialog, keeps the plan submitted, and the Coordinator can reject instead', async () => {
    const MESSAGE = 'A graduation plan for this student was already accepted';
    decideGraduationPlan.mockRejectedValueOnce(serverError(MESSAGE, 409));
    renderPage();
    const dialog = await openDecision('Accept');
    writeNote(dialog, 'Ok.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept' }));

    expect(await within(dialog).findByText(MESSAGE)).toBeTruthy();
    expect(getGraduationReview).toHaveBeenCalledTimes(1);

    // Close this dialog and reject instead: the plan is still submitted, so both buttons are still there.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
  });
});

describe('rejecting', () => {
  it('opens the dialog for Reject only', async () => {
    renderPage();
    const dialog = await openDecision('Reject');

    expect(within(dialog).getByText('Reject graduation plan')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('sends the decision rejected, and goes back to the list instead of reloading: the plan is a private draft again', async () => {
    decideGraduationPlan.mockResolvedValue(submittedPlan({ status: 'draft' }));
    renderPage();
    const dialog = await openDecision('Reject');
    writeNote(dialog, 'Place CSEN 6722 earlier.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText('The graduation plans list')).toBeTruthy();
    expect(decideGraduationPlan).toHaveBeenCalledWith('p1', {
      decision: 'rejected',
      responseNote: 'Place CSEN 6722 earlier.',
    });
    // The plan is not asked for again (it would be a 404).
    expect(getGraduationReview).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Graduation plan rejected/)).toBeTruthy();
  });

  it('needs a response note: nothing is sent without one', async () => {
    renderPage();
    const dialog = await openDecision('Reject');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(
      await within(dialog).findByText('Write a response note before you continue'),
    ).toBeTruthy();
    expect(decideGraduationPlan).not.toHaveBeenCalled();
  });

  it('Cancel closes the dialog and sends nothing', async () => {
    renderPage();
    const dialog = await openDecision('Reject');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(decideGraduationPlan).not.toHaveBeenCalled();
  });
});

describe('a plan without an id of its own', () => {
  it('sends the id of the URL', async () => {
    decideGraduationPlan.mockResolvedValue(submittedPlan({ status: 'draft' }));
    getGraduationReview.mockResolvedValue(submittedPlan({ _id: undefined }));
    renderPage();
    const dialog = await openDecision('Reject');
    writeNote(dialog, 'No.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    await waitFor(() =>
      expect(decideGraduationPlan).toHaveBeenCalledWith('p9', {
        decision: 'rejected',
        responseNote: 'No.',
      }),
    );
  });
});

describe('loading and errors', () => {
  it('shows the loading state until the plan arrives', async () => {
    let arrive;
    getGraduationReview.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    renderPage();
    expect(screen.queryByText('Graduation plan of Tamer Wahba')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();

    arrive(submittedPlan());
    expect(await screen.findByText('Graduation plan of Tamer Wahba')).toBeTruthy();
  });

  it('shows the error with a retry when the plan cannot be loaded', async () => {
    getGraduationReview.mockRejectedValueOnce(serverError('Graduation plan not found', 404));
    renderPage();
    expect(await screen.findByText('Graduation plan not found')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Graduation plan of Tamer Wahba')).toBeTruthy();
    expect(getGraduationReview).toHaveBeenCalledTimes(2);
  });
});
