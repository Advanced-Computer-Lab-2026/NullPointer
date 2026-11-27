import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../src/context/AuthContext';
import { NotifyProvider } from '../src/ui';
import AdvisingStudentDetailsPage from '../src/pages/advisingStudents/AdvisingStudentDetailsPage';
import {
  getAdvisingStudentDetails,
  getAdvisingStudentPreferences,
  getAdvisingStudentSummary,
} from '../src/api/advisingStudents';
import { getAcademicHistory } from '../src/api/academicHistory';
import { requestExitExam } from '../src/api/graduationPlans';
import { serverError } from './helpers/graduationPlanPage';

// Opening the dialog waits for the page, the dialog transition and the history request one after another; on a slow
// CI runner that can pass Testing Library's 1 s default for findBy*, so the test failed at random there.
configure({ asyncUtilTimeout: 5000 });

// REQ-108: "Request exit exam" is on the Advising Student details page, next to "Go to graduation plan", for advisors.
// Its dialog offers only the student's remaining FAILED courses and needs a reason. The server decides every other case
// (an approved exam, an earlier pending request) and its message is shown. The server rules are tested in
// server/tests/exit-exam-requests.test.js.

vi.mock('../src/api/advisingStudents', () => ({
  getAdvisingStudentDetails: vi.fn(),
  getAdvisingStudentPreferences: vi.fn(),
  getAdvisingStudentSummary: vi.fn(),
}));
vi.mock('../src/api/extraHours', () => ({
  getRequestOptions: vi.fn(),
  requestExtraHours: vi.fn(),
}));
vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({ requestExitExam: vi.fn() }));

const STUDENT = {
  studentId: '64-10001',
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg' },
  advisor: { _id: 'a1', fullName: 'Hana Adel', email: 'hana@guc.edu.eg' },
};

const course = (code, name, status) => ({
  code,
  name,
  creditHours: 4,
  prerequisites: [],
  offeringSeasons: ['Winter', 'Spring', 'Summer'],
  status,
});

// Two failed remaining courses and one that was never taken.
const HISTORY = {
  student: { fullName: 'Ahmed Hassan', studentId: '64-10001', currentSemester: 8 },
  remainingNote: null,
  remainingCourses: [
    course('CSEN 6711', 'Software Testing', 'failed'),
    course('CSEN 6712', 'Computer Graphics Basics', 'failed'),
    course('CSEN 801', 'Machine Learning', 'not_taken'),
  ],
};

const renderAs = (user = { id: 'a2', role: 'advisor' }) =>
  render(
    <AuthContext.Provider value={{ user }}>
      <NotifyProvider>
        <MemoryRouter initialEntries={['/advising-students/s1']}>
          <Routes>
            <Route path="/advising-students/:id" element={<AdvisingStudentDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </NotifyProvider>
    </AuthContext.Provider>,
  );

const openDialog = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Request exit exam' }));
  return screen.findByRole('dialog');
};

const fill = async (dialog, { code = 'CSEN 6711', reason = 'Failed the course once.' } = {}) => {
  fireEvent.mouseDown(await within(dialog).findByRole('combobox', { name: /Failed course/ }));
  fireEvent.click(screen.getByRole('option', { name: new RegExp(code) }));
  if (reason)
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: reason } });
};

const send = (dialog) =>
  fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));

beforeEach(() => {
  vi.resetAllMocks();
  getAdvisingStudentDetails.mockResolvedValue(STUDENT);
  getAdvisingStudentPreferences.mockResolvedValue({ submitted: false });
  getAdvisingStudentSummary.mockResolvedValue(null);
  getAcademicHistory.mockResolvedValue(HISTORY);
});

describe('the "Request exit exam" button', () => {
  it('is next to "Go to graduation plan" for an advisor, in the same style', async () => {
    renderAs();
    const exam = await screen.findByRole('button', { name: 'Request exit exam' });
    const plan = screen.getByRole('button', { name: 'Go to graduation plan' });

    expect(exam.parentElement).toBe(plan.parentElement);
    expect(plan.compareDocumentPosition(exam) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(exam.className).toBe(plan.className);
  });

  it.each(['coordinator', 'advising_student', 'admin'])(
    'is hidden from the %s role',
    async (role) => {
      renderAs({ id: 'u1', role });
      expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Request exit exam' })).toBeNull();
    },
  );

  it('shows to an advisor who is not the assigned advisor of the student', async () => {
    renderAs({ id: 'someone-else', role: 'advisor' });
    expect(await screen.findByRole('button', { name: 'Request exit exam' })).toBeTruthy();
  });
});

describe('the dialog', () => {
  it('opens with the failed courses of the student only, and loads them from the academic history', async () => {
    renderAs();
    const dialog = await openDialog();
    fireEvent.mouseDown(await within(dialog).findByRole('combobox', { name: /Failed course/ }));

    expect(getAcademicHistory).toHaveBeenCalledWith('64-10001');
    expect(screen.getByRole('option', { name: /CSEN 6711/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /CSEN 6712/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /CSEN 801/ })).toBeNull();
  });

  it('has a visible Cancel that closes it and sends nothing', async () => {
    renderAs();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(requestExitExam).not.toHaveBeenCalled();
  });

  it('says there is nothing to request when the student has no failed course', async () => {
    getAcademicHistory.mockResolvedValue({
      ...HISTORY,
      remainingCourses: [course('CSEN 801', 'Machine Learning', 'not_taken')],
    });
    renderAs();
    const dialog = await openDialog();

    expect(await within(dialog).findByText('No failed courses')).toBeTruthy();
    expect(within(dialog).queryByRole('combobox', { name: /Failed course/ })).toBeNull();
  });

  it('shows the error with a retry when the courses cannot be loaded', async () => {
    getAcademicHistory.mockRejectedValueOnce(serverError('Student not found', 404));
    renderAs();
    const dialog = await openDialog();

    expect(await within(dialog).findByText('Student not found')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByRole('combobox', { name: /Failed course/ })).toBeTruthy();
  });
});

describe('sending the request', () => {
  it('needs a reason: nothing is sent without one', async () => {
    renderAs();
    const dialog = await openDialog();
    await fill(dialog, { reason: '' });
    send(dialog);

    expect(await within(dialog).findByText('Write the reason for the exit exam')).toBeTruthy();
    expect(requestExitExam).not.toHaveBeenCalled();
  });

  it('does not accept a reason of only spaces', async () => {
    renderAs();
    const dialog = await openDialog();
    await fill(dialog, { reason: '   ' });
    send(dialog);

    expect(await within(dialog).findByText('Write the reason for the exit exam')).toBeTruthy();
    expect(requestExitExam).not.toHaveBeenCalled();
  });

  it('needs a course: nothing is sent without one', async () => {
    renderAs();
    const dialog = await openDialog();
    fireEvent.change(await within(dialog).findByLabelText(/Reason/), {
      target: { value: 'Failed once.' },
    });
    send(dialog);

    expect(await within(dialog).findByText('Choose the course for the exit exam')).toBeTruthy();
    expect(requestExitExam).not.toHaveBeenCalled();
  });

  it('sends the student, the course and the reason once, says it is pending and closes the dialog', async () => {
    requestExitExam.mockResolvedValue({
      _id: 'r1',
      courseCode: 'CSEN 6711',
      reason: 'Failed the course once.',
      status: 'pending',
    });
    renderAs();
    const dialog = await openDialog();
    await fill(dialog, { code: 'CSEN 6711', reason: '  Failed the course once.  ' });
    send(dialog);

    expect(await screen.findByText(/Exit exam requested for CSEN 6711/)).toBeTruthy();
    expect(screen.getByText(/pending/)).toBeTruthy();
    expect(requestExitExam).toHaveBeenCalledTimes(1);
    expect(requestExitExam).toHaveBeenCalledWith(
      '64-10001',
      'CSEN 6711',
      'Failed the course once.',
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('starts empty the next time it opens', async () => {
    requestExitExam.mockResolvedValue({ _id: 'r1', courseCode: 'CSEN 6711', status: 'pending' });
    renderAs();
    let dialog = await openDialog();
    await fill(dialog);
    send(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    dialog = await openDialog();
    expect((await within(dialog).findByLabelText(/Reason/)).value).toBe('');
  });

  it.each([
    ['an approved exit exam', 'This student already has an approved exit exam'],
    [
      'a pending request of this advisor',
      'You already have a pending exit exam request for this student',
    ],
  ])('shows the message of the server for %s and keeps what was typed', async (_name, message) => {
    requestExitExam.mockRejectedValue(serverError(message, 409));
    renderAs();
    const dialog = await openDialog();
    await fill(dialog, { reason: 'Failed once.' });
    send(dialog);

    expect(await within(dialog).findByText(message)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(within(dialog).getByLabelText(/Reason/).value).toBe('Failed once.');
    expect(screen.queryByText(/Exit exam requested/)).toBeNull();
  });

  it.each([
    [400, 'CSEN 6711 is not a failed remaining course of this student'],
    [403, 'Academic history is available for advising students only'],
    [404, 'Student not found'],
  ])('shows the message of the server for a %s answer', async (status, message) => {
    requestExitExam.mockRejectedValue(serverError(message, status));
    renderAs();
    const dialog = await openDialog();
    await fill(dialog);
    send(dialog);

    expect(await within(dialog).findByText(message)).toBeTruthy();
  });
});
