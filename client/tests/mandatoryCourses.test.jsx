import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MandatoryCoursesPanel from '../src/components/draft/MandatoryCoursesPanel';
import { getAdvisingCourses, saveMandatoryCourses } from '../src/api/advisingCourses';
import { requestMandatoryRemoval } from '../src/api/mandatoryRemovals';
import useAuth from '../src/hooks/useAuth';

// REQ-063 (choose the mandatory courses), REQ-064 (request a removal) and REQ-073 (the hours summary).
vi.mock('../src/api/advisingCourses', () => ({
  getAdvisingCourses: vi.fn(),
  saveMandatoryCourses: vi.fn(),
}));
vi.mock('../src/api/mandatoryRemovals', () => ({ requestMandatoryRemoval: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));
vi.mock('../src/hooks/useAuth', () => ({ default: vi.fn() }));

const STUDENT_ID = '64-10001';
const TERM_ID = '64b0000000000000000000a1';

const course = (code, hours, overrides = {}) => ({
  courseCode: code,
  courseName: `${code} name`,
  creditHours: hours,
  reason: 'failed',
  selected: false,
  removalRequest: null,
  ...overrides,
});
const courses = (overrides = {}) => ({
  student: { studentId: STUDENT_ID, fullName: 'Ahmed Hassan', currentSemester: 3 },
  term: { id: TERM_ID, season: 'Winter', academicYear: '2026/2027' },
  status: 'draft',
  isEditable: true,
  allowedHours: 34,
  maximumHours: 34,
  mandatoryHours: 0,
  candidates: [course('CSEN 301', 6), course('MATH 201', 4, { reason: 'unattended' })],
  removedCourses: [],
  ...overrides,
});

const renderPanel = (props = {}) =>
  render(
    <MandatoryCoursesPanel studentId={STUDENT_ID} termId={TERM_ID} editable entries={[]} offerings={[]} {...props} />,
  );
// The number shown on a summary card, found by the card's label
const cardValue = (label) => within(screen.getByText(label).parentElement);

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ user: { role: 'advisor' } });
  getAdvisingCourses.mockResolvedValue(courses());
});

describe('REQ-063 choose the mandatory courses', () => {
  it('lists the mandatory candidates and asks the server with the student and term', async () => {
    renderPanel();
    expect(await screen.findByText('CSEN 301')).toBeTruthy();
    expect(screen.getByText('MATH 201')).toBeTruthy();
    expect(getAdvisingCourses).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID });
    expect(screen.getByRole('button', { name: 'Save mandatory courses' }).disabled).toBe(true);
  });

  it('chooses a course, updates the hours at once and saves the choice', async () => {
    const user = userEvent.setup();
    saveMandatoryCourses.mockResolvedValue(
      courses({
        mandatoryHours: 6,
        candidates: [course('CSEN 301', 6, { selected: true }), course('MATH 201', 4, { reason: 'unattended' })],
      }),
    );
    renderPanel();
    await screen.findByText('CSEN 301');

    await user.click(screen.getByRole('checkbox', { name: 'Include CSEN 301 in the schedule' }));
    expect(cardValue('Selected hours').getByText('6')).toBeTruthy();
    expect(cardValue('Remaining hours').getByText('28')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Save mandatory courses' }));
    await waitFor(() =>
      expect(saveMandatoryCourses).toHaveBeenCalledWith(STUDENT_ID, {
        termId: TERM_ID,
        courseCodes: ['CSEN 301'],
      }),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save mandatory courses' }).disabled).toBe(true));
    expect(screen.queryByText(/choice of mandatory courses is not saved yet/)).toBeNull();
  });

  it('warns while the choice is not saved', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('CSEN 301');
    expect(screen.queryByText(/choice of mandatory courses is not saved yet/)).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Include CSEN 301 in the schedule' }));
    expect(screen.getByText(/choice of mandatory courses is not saved yet/)).toBeTruthy();
  });

  it('keeps the choice when saving fails', async () => {
    const user = userEvent.setup();
    saveMandatoryCourses.mockRejectedValue({ response: { data: { message: 'Only a draft can be edited' } } });
    renderPanel();
    await screen.findByText('CSEN 301');
    await user.click(screen.getByRole('checkbox', { name: 'Include CSEN 301 in the schedule' }));
    await user.click(screen.getByRole('button', { name: 'Save mandatory courses' }));
    await waitFor(() => expect(saveMandatoryCourses).toHaveBeenCalled());
    expect(screen.getByRole('checkbox', { name: 'Include CSEN 301 in the schedule' }).checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Save mandatory courses' }).disabled).toBe(false);
  });

  it('says which offered mandatory courses are still left out', async () => {
    // CSEN 301 is offered this term; MATH 201 is not, so it cannot be required
    renderPanel({ offerings: [{ id: 'o1', code: 'csen 301', creditHours: 6 }] });
    await screen.findByText('CSEN 301');
    expect(screen.getByText(/Include CSEN 301 or request its removal/)).toBeTruthy();
    expect(screen.queryByText(/MATH 201 or request/)).toBeNull();
  });

  it('does not ask for anything once the offered mandatory courses are chosen', async () => {
    getAdvisingCourses.mockResolvedValue(
      courses({ candidates: [course('CSEN 301', 6, { selected: true }), course('MATH 201', 4)] }),
    );
    renderPanel({ offerings: [{ id: 'o1', code: 'CSEN 301', creditHours: 6 }] });
    await screen.findByText('CSEN 301');
    expect(screen.queryByText('Mandatory courses come first')).toBeNull();
  });

  it('is read-only when the schedule is not an open draft', async () => {
    getAdvisingCourses.mockResolvedValue(courses({ isEditable: false }));
    renderPanel();
    await screen.findByText('CSEN 301');
    expect(screen.getByRole('checkbox', { name: 'Include CSEN 301 in the schedule' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save mandatory courses' })).toBeNull();
    expect(screen.getByText(/can only be changed while the schedule is an open draft/)).toBeTruthy();
  });

  it('says so when there is nothing mandatory', async () => {
    getAdvisingCourses.mockResolvedValue(courses({ candidates: [] }));
    renderPanel();
    expect(await screen.findByText('No mandatory courses')).toBeTruthy();
  });

  it('shows the courses taken out by an approved removal', async () => {
    getAdvisingCourses.mockResolvedValue(
      courses({ removedCourses: [{ courseCode: 'PHYS 201', courseName: 'Physics', creditHours: 4 }] }),
    );
    renderPanel();
    expect(await screen.findByText(/Removed from the mandatory courses of this term: PHYS 201/)).toBeTruthy();
  });

  it('shows an error with a way to try again', async () => {
    const user = userEvent.setup();
    getAdvisingCourses.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    renderPanel();
    expect(await screen.findByText('Server down')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('CSEN 301')).toBeTruthy();
    expect(getAdvisingCourses).toHaveBeenCalledTimes(2);
  });

  it('keeps the hours of the picked slots visible when loading fails', async () => {
    getAdvisingCourses.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    renderPanel({
      entries: [{ offeringId: 'o1', slotId: 's1', week: null }],
      offerings: [{ id: 'o1', code: 'CSEN 401', creditHours: 6 }],
    });
    expect(await screen.findByText('Server down')).toBeTruthy();
    expect(cardValue('Selected hours').getByText('6')).toBeTruthy();
    expect(screen.getAllByText('Could not load the allowance').length).toBeGreaterThan(0);
  });
});

describe('REQ-073 credit-hours summary', () => {
  it('adds the courses picked in the editor to the selected hours', async () => {
    renderPanel({
      entries: [{ offeringId: 'o1', slotId: 's1', week: null }],
      offerings: [{ id: 'o1', code: 'CSEN 401', creditHours: 6 }],
    });
    await screen.findByText('CSEN 301');
    expect(cardValue('Selected hours').getByText('6')).toBeTruthy();
    expect(cardValue('Allowed hours').getByText('34')).toBeTruthy();
  });

  it('warns when the schedule goes over the allowed hours', async () => {
    getAdvisingCourses.mockResolvedValue(courses({ allowedHours: 4 }));
    renderPanel({
      entries: [{ offeringId: 'o1', slotId: 's1', week: null }],
      offerings: [{ id: 'o1', code: 'CSEN 401', creditHours: 6 }],
    });
    expect(await screen.findByText('Over the allowed hours')).toBeTruthy();
    expect(cardValue('Extra hours').getByText('2')).toBeTruthy();
  });

  it('shows no allowance for a semester that has none', async () => {
    getAdvisingCourses.mockResolvedValue(courses({ allowedHours: null }));
    renderPanel();
    await screen.findByText('CSEN 301');
    expect(cardValue('Allowed hours').getByText('-')).toBeTruthy();
    expect(screen.getAllByText('No allowance set for this semester').length).toBeGreaterThan(0);
    expect(screen.queryByText('Over the allowed hours')).toBeNull();
  });

  it('warns when the mandatory courses use all the allowed hours', async () => {
    getAdvisingCourses.mockResolvedValue(
      courses({
        allowedHours: 6,
        mandatoryHours: 6,
        candidates: [course('CSEN 301', 6, { selected: true })],
      }),
    );
    renderPanel();
    expect(await screen.findByText(/mandatory courses use all the allowed hours/)).toBeTruthy();
  });
});

describe('REQ-064 request the removal of a mandatory course', () => {
  async function openForm(user) {
    renderPanel();
    await screen.findByText('CSEN 301');
    const row = screen.getByText('CSEN 301').closest('tr');
    await user.click(within(row).getByRole('button', { name: 'Request removal' }));
    return screen.findByRole('form', { name: 'Request removal of CSEN 301' });
  }

  it('does not send an empty form and shows what is missing', async () => {
    const user = userEvent.setup();
    const form = await openForm(user);
    await user.click(within(form).getByRole('button', { name: 'Send request' }));
    expect(within(form).getByText('Choose a reason')).toBeTruthy();
    expect(within(form).getByText('Add a short note for the Coordinator')).toBeTruthy();
    expect(requestMandatoryRemoval).not.toHaveBeenCalled();
  });

    it('sends the reason and note, then reloads the courses', async () => {
    const user = userEvent.setup();
    requestMandatoryRemoval.mockResolvedValue({ id: 'r1', status: 'pending' });
    const form = await openForm(user);

    await user.click(within(form).getByRole('combobox', { name: /reason/i }));
    await user.click(await screen.findByRole('option', { name: 'Makeup eligibility' }));
    await user.type(within(form).getByRole('textbox', { name: /note for the coordinator/i }), 'Still has a first makeup');
    await user.click(within(form).getByRole('button', { name: 'Send request' }));

    await waitFor(() =>
      expect(requestMandatoryRemoval).toHaveBeenCalledWith({
        studentId: STUDENT_ID,
        termId: TERM_ID,
        courseCode: 'CSEN 301',
        reason: 'makeup_eligibility',
        note: 'Still has a first makeup',
      }),
    );
    await waitFor(() => expect(getAdvisingCourses).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  });

  it('keeps the form open and shows the server message when the request is refused', async () => {
    const user = userEvent.setup();
    requestMandatoryRemoval.mockRejectedValue({
      response: {
        data: {
          message: 'Validation failed',
          details: [{ path: 'reason', message: 'The student has not completed more than 157 hours' }],
        },
      },
    });
    const form = await openForm(user);
    await user.click(within(form).getByRole('combobox', { name: /reason/i }));
    await user.click(await screen.findByRole('option', { name: /more than 157 completed hours/ }));
    await user.type(within(form).getByRole('textbox', { name: /note for the coordinator/i }), 'Over 157 hours');
    await user.click(within(form).getByRole('button', { name: 'Send request' }));
    expect(await within(form).findByText('The student has not completed more than 157 hours')).toBeTruthy();
    expect(screen.getByRole('form')).toBeTruthy();
  });

  it('can be cancelled', async () => {
    const user = userEvent.setup();
    const form = await openForm(user);
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
    expect(requestMandatoryRemoval).not.toHaveBeenCalled();
  });

  it('shows a waiting request instead of the button', async () => {
    getAdvisingCourses.mockResolvedValue(
      courses({
        candidates: [course('CSEN 301', 6, { removalRequest: { id: 'r1', status: 'pending' } })],
      }),
    );
    renderPanel();
    expect(await screen.findByText('Removal pending')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Request removal' })).toBeNull();
  });

  it('offers to request again after a rejection', async () => {
    getAdvisingCourses.mockResolvedValue(
      courses({
        candidates: [course('CSEN 301', 6, { removalRequest: { id: 'r1', status: 'rejected' } })],
      }),
    );
    renderPanel();
    expect(await screen.findByText('Removal rejected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Request again' })).toBeTruthy();
  });

  it('is for advisors only: a coordinator sees no request button', async () => {
    useAuth.mockReturnValue({ user: { role: 'coordinator' } });
    renderPanel();
    await screen.findByText('CSEN 301');
    expect(screen.queryByRole('button', { name: 'Request removal' })).toBeNull();
  });
});

// REQ-060: the hours summary of the bachelor term (docs/schema.md, 'Bachelor term')
describe('REQ-073 hours summary in the bachelor term (REQ-060)', () => {
  const bachelorProject = {
    courseCode: 'CSEN 6801',
    projectHours: 20,
    courseCodes: ['CSEN 401'],
    approved: true,
    message: 'This is the student bachelor term. Only the bachelor project courses can be taken: CSEN 401.',
  };

  it('counts the project hours as selected and every picked course hour as extra', async () => {
    getAdvisingCourses.mockResolvedValue(courses({ allowedHours: 24, candidates: [], bachelorProject }));
    renderPanel({
      offerings: [{ id: 'o1', code: 'CSEN 401', creditHours: 6 }],
      entries: [{ offeringId: 'o1', slotId: 's1' }],
    });
    expect(await screen.findByText('Bachelor term')).toBeTruthy();
    expect(screen.getByText(/uses 20 hours. This is the student bachelor term/)).toBeTruthy();
    expect(cardValue('Selected hours').getByText('26')).toBeTruthy();
    expect(cardValue('Extra hours').getByText('6')).toBeTruthy();
    expect(screen.getByText('20 from the bachelor project')).toBeTruthy();
    expect(screen.queryByText('Over the allowed hours')).toBeNull();
  });

  it('shows the normal summary in a normal term', async () => {
    renderPanel();
    await screen.findByText('CSEN 301');
    expect(screen.queryByText('Bachelor term')).toBeNull();
  });
});
