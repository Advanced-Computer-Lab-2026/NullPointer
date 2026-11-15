import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotifyProvider } from '../src/ui';
import AddedCoursesCard from '../src/components/draft/AddedCoursesCard';
import DraftCoursesPanel from '../src/components/draft/DraftCoursesPanel';
import {
  addDraftCourse,
  getAdvisingCourses,
  getDraftCourses,
  removeDraftCourse,
  saveMandatoryCourses,
} from '../src/api/advisingCourses';
import useAuth from '../src/hooks/useAuth';

// REQ-071 (add an eligible non-mandatory course to the draft) and REQ-072 (remove one from it).
vi.mock('../src/api/advisingCourses', () => ({
  getAdvisingCourses: vi.fn(),
  saveMandatoryCourses: vi.fn(),
  getDraftCourses: vi.fn(),
  addDraftCourse: vi.fn(),
  removeDraftCourse: vi.fn(),
}));
vi.mock('../src/api/mandatoryRemovals', () => ({ requestMandatoryRemoval: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));
vi.mock('../src/hooks/useAuth', () => ({ default: vi.fn() }));

const STUDENT_ID = '64-10001';
const TERM_ID = '64b0000000000000000000a1';

const added = (overrides = {}) => ({
  courseCode: 'CSEN 401',
  courseName: 'Databases',
  creditHours: 6,
  slotsPicked: 0,
  offered: true,
  added: true,
  ...overrides,
});
const eligible = [
  { courseCode: 'CSEN 402', courseName: 'Networks', creditHours: 6, type: 'core', recommendedSemester: 5 },
  { courseCode: 'MATH 301', courseName: 'Calculus', creditHours: 4, type: 'core', recommendedSemester: 5 },
];
const courses = (overrides = {}) => ({
  term: { id: TERM_ID, academicYear: '2026/2027', season: 'Winter' },
  isEditable: true,
  courses: [added()],
  eligible,
  addBlockedReason: null,
  bachelorTerm: null,
  ...overrides,
});

let onLoaded;
let onDraftChanged;
const renderCard = (props = {}) =>
  render(
    <NotifyProvider>
      <AddedCoursesCard
        studentId={STUDENT_ID}
        termId={TERM_ID}
        editable
        dirty={false}
        entries={[]}
        offerings={[]}
        onLoaded={onLoaded}
        onDraftChanged={onDraftChanged}
        {...props}
      />
    </NotifyProvider>,
  );
const chooseCourse = async (user, name) => {
  await user.click(screen.getByRole('combobox', { name: 'Add an eligible course' }));
  await user.click(await screen.findByRole('option', { name }));
};

beforeEach(() => {
  vi.clearAllMocks();
  onLoaded = vi.fn();
  onDraftChanged = vi.fn();
  useAuth.mockReturnValue({ user: { role: 'advisor' } });
  getDraftCourses.mockResolvedValue(courses());
});

describe('REQ-071 the other courses of the draft and adding one', () => {
  it('lists the added courses with their hours and slots, asking the server with the student and term', async () => {
    renderCard();
    expect(await screen.findByText('CSEN 401')).toBeTruthy();
    expect(screen.getByText('Databases')).toBeTruthy();
    expect(screen.getByText('No slots yet')).toBeTruthy();
    expect(getDraftCourses).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID });
  });

  it('counts the slots picked right now in the editor, saved or not', async () => {
    renderCard({
      entries: [{ offeringId: 'o1', slotId: 's1' }, { offeringId: 'o1', slotId: 's2' }],
      offerings: [{ id: 'o1', code: 'CSEN 401' }],
    });
    expect(await screen.findByText('2 picked')).toBeTruthy();
    expect(screen.queryByText('No slots yet')).toBeNull();
  });

  it('says when a course is no longer offered', async () => {
    getDraftCourses.mockResolvedValue(courses({ courses: [added({ offered: false })] }));
    renderCard();
    expect(await screen.findByText('Not offered')).toBeTruthy();
  });

  it('says so when no other course is in the draft', async () => {
    getDraftCourses.mockResolvedValue(courses({ courses: [] }));
    renderCard();
    expect(await screen.findByText('No other courses yet')).toBeTruthy();
  });

  it('tells the hours summary which courses the draft holds', async () => {
    renderCard();
    await screen.findByText('CSEN 401');
    expect(onLoaded).toHaveBeenLastCalledWith([added()]);
  });

  it('adds the chosen eligible course, shows it at once and says to pick its slots', async () => {
    const user = userEvent.setup();
    const onAdded = vi.fn();
    addDraftCourse.mockResolvedValue(
      courses({
        courses: [added(), added({ courseCode: 'CSEN 402', courseName: 'Networks' })],
        eligible: [eligible[1]],
      }),
    );
    renderCard({ onAdded });
    await screen.findByText('CSEN 401');
    await chooseCourse(user, /CSEN 402/);
    await user.click(screen.getByRole('button', { name: 'Add course' }));
    await waitFor(() =>
      expect(addDraftCourse).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID, courseCode: 'CSEN 402' }),
    );
    expect(await screen.findByText('Networks')).toBeTruthy();
    expect(await screen.findByText('CSEN 402 added. Pick its slots in Courses this term.')).toBeTruthy();
    expect(onLoaded).toHaveBeenLastCalledWith([
      added(),
      added({ courseCode: 'CSEN 402', courseName: 'Networks' }),
    ]);
    expect(screen.getByRole('button', { name: 'Add course' }).disabled).toBe(true); // nothing chosen any more
    expect(onAdded).toHaveBeenCalledTimes(1); // the editor then offers the course's slots (REQ-075)
  });

  it('cannot add before a course is chosen', async () => {
    renderCard();
    await screen.findByText('CSEN 401');
    expect(screen.getByRole('button', { name: 'Add course' }).disabled).toBe(true);
  });

  it('waits for the mandatory courses: says so and does not offer adding', async () => {
    getDraftCourses.mockResolvedValue(
      courses({ addBlockedReason: 'Choose the mandatory courses first: CSEN 301. Include them or request their removal' }),
    );
    renderCard();
    expect(await screen.findByText(/Choose the mandatory courses first: CSEN 301/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add course' }).disabled).toBe(true);
    expect(screen.getByRole('combobox', { name: 'Add an eligible course' }).disabled).toBe(true);
  });

  it('shows the way the server refuses a course and keeps the list as it was', async () => {
    const user = userEvent.setup();
    addDraftCourse.mockRejectedValue({
      response: {
        data: { message: 'Adding MATH 301 (4 hours) would make 34 hours, but 30 are allowed. Request extra hours for it first' },
      },
    });
    renderCard();
    await screen.findByText('CSEN 401');
    await chooseCourse(user, /MATH 301/);
    await user.click(screen.getByRole('button', { name: 'Add course' }));
    expect(
      await screen.findByText('Adding MATH 301 (4 hours) would make 34 hours, but 30 are allowed. Request extra hours for it first'),
    ).toBeTruthy();
    expect(screen.queryByText('Calculus')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add course' }).disabled).toBe(false); // the choice is kept to try again
  });

  it('explains the bachelor term', async () => {
    getDraftCourses.mockResolvedValue(courses({ bachelorTerm: { courseCodes: ['CSEN 961'], approved: true } }));
    renderCard();
    expect(await screen.findByText(/bachelor term: only the bachelor project.s approved courses can be added \(CSEN 961\)/)).toBeTruthy();
  });

  it('is read-only when the schedule is not an open draft', async () => {
    getDraftCourses.mockResolvedValue(courses({ isEditable: false }));
    renderCard();
    await screen.findByText('CSEN 401');
    expect(screen.getByText(/can only be added or removed while the schedule is an open draft/)).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Add an eligible course' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove' }).disabled).toBe(true);
  });

  it('shows an error with a way to try again', async () => {
    const user = userEvent.setup();
    getDraftCourses.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    renderCard();
    expect(await screen.findByText('Server down')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('CSEN 401')).toBeTruthy();
    expect(getDraftCourses).toHaveBeenCalledTimes(2);
  });
});

describe('REQ-072 remove a non-mandatory course', () => {
  it('asks in a confirmation dialog first, then removes the course and its slots and hands over the draft', async () => {
    const user = userEvent.setup();
    const draft = { schedule: { id: 's1', entries: [], version: '2026-11-10T10:00:00.000Z' } };
    removeDraftCourse.mockResolvedValue({ ...courses({ courses: [] }), draft });
    renderCard({
      entries: [{ offeringId: 'o1', slotId: 's1' }, { offeringId: 'o1', slotId: 's2' }],
      offerings: [{ id: 'o1', code: 'CSEN 401' }],
    });
    await screen.findByText('CSEN 401');

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove CSEN 401 from the draft?')).toBeTruthy();
    expect(within(dialog).getByText(/CSEN 401 Databases leaves this draft, with its 2 picked slots/)).toBeTruthy();
    expect(removeDraftCourse).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Remove course' }));
    await waitFor(() => expect(removeDraftCourse).toHaveBeenCalledWith(STUDENT_ID, 'CSEN 401', { termId: TERM_ID }));
    expect(await screen.findByText('No other courses yet')).toBeTruthy();
    expect(onDraftChanged).toHaveBeenCalledWith(draft);
    expect(await screen.findByText('CSEN 401 removed from the draft.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('can be cancelled before anything is removed', async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByText('CSEN 401');
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('CSEN 401')).toBeTruthy();
    expect(removeDraftCourse).not.toHaveBeenCalled();
  });

  it('needs the draft saved first, and says so', async () => {
    renderCard({ dirty: true });
    await screen.findByText('CSEN 401');
    expect(screen.getByRole('button', { name: 'Remove' }).disabled).toBe(true);
    expect(screen.getByText('Save the draft before removing a course.')).toBeTruthy();
  });

  it('shows the way the server refuses (a mandatory course) and closes the dialog', async () => {
    const user = userEvent.setup();
    removeDraftCourse.mockRejectedValue({
      response: { data: { message: 'CSEN 401 is a mandatory course. To take it out of the schedule, request its removal and wait for the Coordinator\'s decision' } },
    });
    renderCard();
    await screen.findByText('CSEN 401');
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove course' }));
    expect(await screen.findByText(/is a mandatory course. To take it out of the schedule/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onDraftChanged).not.toHaveBeenCalled();
  });
});

describe('the courses panel in the editor (REQ-073 with REQ-071)', () => {
  const mandatory = () => ({
    student: { studentId: STUDENT_ID, fullName: 'Ahmed Hassan', currentSemester: 5 },
    term: { id: TERM_ID, season: 'Winter', academicYear: '2026/2027' },
    status: 'draft',
    isEditable: true,
    allowedHours: 30,
    maximumHours: 34,
    mandatoryHours: 0,
    candidates: [],
    removedCourses: [],
    bachelorProject: null,
  });
  const cardValue = (label) => within(screen.getByText(label).parentElement);

  it('counts an added course in the selected hours before its slots are picked', async () => {
    getAdvisingCourses.mockResolvedValue(mandatory());
    render(
      <NotifyProvider>
        <DraftCoursesPanel studentId={STUDENT_ID} termId={TERM_ID} editable dirty={false} entries={[]} offerings={[]} onDraftChanged={onDraftChanged} />
      </NotifyProvider>,
    );
    expect(await screen.findByText('CSEN 401')).toBeTruthy();
    await waitFor(() => expect(cardValue('Selected hours').getByText('6')).toBeTruthy());
    expect(cardValue('Remaining hours').getByText('24')).toBeTruthy();
  });

  it('loads the other courses again when the draft is saved (a new version)', async () => {
    getAdvisingCourses.mockResolvedValue(mandatory());
    const panel = (draftVersion) => (
      <NotifyProvider>
        <DraftCoursesPanel studentId={STUDENT_ID} termId={TERM_ID} editable dirty={false} entries={[]} offerings={[]} draftVersion={draftVersion} onDraftChanged={onDraftChanged} />
      </NotifyProvider>
    );
    const { rerender } = render(panel('2026-11-10T10:00:00.000Z'));
    await screen.findByText('CSEN 401');
    expect(getDraftCourses).toHaveBeenCalledTimes(1);
    getDraftCourses.mockResolvedValue(
      courses({ courses: [added(), added({ courseCode: 'MATH 301', courseName: 'Calculus', added: false })] }),
    );
    rerender(panel('2026-11-10T11:00:00.000Z'));
    expect(await screen.findByText('Calculus')).toBeTruthy();
    expect(getDraftCourses).toHaveBeenCalledTimes(2);
  });

  it('lifts the "choose the mandatory courses first" warning as soon as the mandatory courses are saved', async () => {
    const candidate = (selected) => ({
      courseCode: 'CSEN 955',
      courseName: 'Compiler Construction',
      creditHours: 6,
      reason: 'unattended',
      selected,
      removalRequest: null,
    });
    const reason = 'Choose the mandatory courses first: CSEN 955. Include them or request their removal';
    const user = userEvent.setup();
    const onCoursesChanged = vi.fn();
    getAdvisingCourses.mockResolvedValue({ ...mandatory(), mandatoryHours: 6, candidates: [candidate(false)] });
    saveMandatoryCourses.mockResolvedValue({ ...mandatory(), mandatoryHours: 6, candidates: [candidate(true)] });
    getDraftCourses
      .mockResolvedValueOnce(courses({ addBlockedReason: reason }))
      .mockResolvedValue(courses({ addBlockedReason: null }));
    render(
      <NotifyProvider>
        <DraftCoursesPanel studentId={STUDENT_ID} termId={TERM_ID} editable dirty={false} entries={[]} offerings={[]} onDraftChanged={onDraftChanged} onCoursesChanged={onCoursesChanged} />
      </NotifyProvider>,
    );
    expect(await screen.findByText(reason)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Add an eligible course' }).disabled).toBe(true);

    await user.click(screen.getByRole('checkbox', { name: 'Include CSEN 955 in the schedule' }));
    await user.click(screen.getByRole('button', { name: 'Save mandatory courses' }));

    await waitFor(() => expect(screen.queryByText(reason)).toBeNull());
    expect(getDraftCourses).toHaveBeenCalledTimes(2);
    expect(onCoursesChanged).toHaveBeenCalledTimes(1); // the editor lists the chosen courses again (REQ-075)
    expect(screen.getByRole('combobox', { name: 'Add an eligible course' }).disabled).toBe(false);
    await user.click(screen.getByRole('combobox', { name: 'Add an eligible course' }));
    expect(await screen.findByRole('option', { name: /CSEN 402/ })).toBeTruthy();
  });
});