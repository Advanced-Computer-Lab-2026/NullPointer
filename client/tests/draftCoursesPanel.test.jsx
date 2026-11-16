import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotifyProvider } from '../src/ui';
import DraftCoursesPanel from '../src/components/draft/DraftCoursesPanel';
import {
  addDraftCourse,
  getAdvisingCourses,
  getDraftCourses,
  removeDraftCourse,
  saveMandatoryCourses,
} from '../src/api/advisingCourses';
import { requestMandatoryRemoval } from '../src/api/mandatoryRemovals';
import useAuth from '../src/hooks/useAuth';

// The draft editor's one list of courses: mandatory courses (REQ-061/063/064), courses added to the draft (REQ-071/072)
// and eligible courses (REQ-070), each with Add or Remove, Pick slots (REQ-075), and the hours summary (REQ-073).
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

const candidate = (code, hours, overrides = {}) => ({
  courseCode: code,
  courseName: `${code} name`,
  creditHours: hours,
  reason: 'failed',
  selected: false,
  removalRequest: null,
  ...overrides,
});
const mandatory = (overrides = {}) => ({
  status: 'draft',
  isEditable: true,
  allowedHours: 34,
  maximumHours: 34,
  mandatoryHours: 0,
  candidates: [candidate('CSEN 301', 6, { selected: true }), candidate('MATH 201', 4, { reason: 'unattended' })],
  removedCourses: [],
  bachelorProject: null,
  ...overrides,
});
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
  { courseCode: 'CSEN 402', courseName: 'Networks', creditHours: 6, type: 'core', recommendedSemester: 5, prerequisites: ['CSEN 202'] },
  { courseCode: 'DMET 502', courseName: 'Graphics', creditHours: 4, type: 'elective', recommendedSemester: 7, prerequisites: [] },
];
const others = (overrides = {}) => ({
  term: { id: TERM_ID, academicYear: '2026/2027', season: 'Winter' },
  isEditable: true,
  courses: [added()],
  eligible,
  addBlockedReason: null,
  bachelorTerm: null,
  ...overrides,
});
// the editor's offerings (code -> id) and picks: CSEN 301 has two slots picked
const offerings = [
  { id: 'o301', code: 'CSEN 301', name: 'CSEN 301 name', creditHours: 6, slots: [] },
  { id: 'o401', code: 'CSEN 401', name: 'Databases', creditHours: 6, slots: [] },
  { id: 'o201', code: 'MATH 201', name: 'MATH 201 name', creditHours: 4, slots: [] }, // the mandatory course not chosen yet
];
const picks = [
  { offeringId: 'o301', slotId: 's1', week: null },
  { offeringId: 'o301', slotId: 's2', week: null },
];

let handlers;
const renderPanel = (props = {}) =>
  render(
    <NotifyProvider>
      <DraftCoursesPanel
        studentId={STUDENT_ID}
        termId={TERM_ID}
        editable
        dirty={false}
        entries={picks}
        offerings={offerings}
        {...handlers}
        {...props}
      />
    </NotifyProvider>,
  );
const rowOf = (code) => screen.getByText(code).closest('tr');
// The number shown on a summary card, found by the card's label
const cardValue = (label) => within(screen.getByText(label).parentElement);

beforeEach(() => {
  vi.clearAllMocks();
  handlers = {
    onDraftChanged: vi.fn(),
    onCoursesChanged: vi.fn(),
    onSlotsRemoved: vi.fn(),
    onPickSlots: vi.fn(),
  };
  useAuth.mockReturnValue({ user: { role: 'advisor' } });
  getAdvisingCourses.mockResolvedValue(mandatory());
  getDraftCourses.mockResolvedValue(others());
});

describe('one list of the courses of the draft and the courses that can be added', () => {
  it('lists the mandatory, added and eligible courses, the draft courses first, asking with the student and term', async () => {
    renderPanel();
    await screen.findByText('CSEN 301');
    expect(getAdvisingCourses).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID });
    expect(getDraftCourses).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID });
    const codes = screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent);
    expect(codes).toEqual([
      'CSEN 301CSEN 301 name', // chosen mandatory course
      'CSEN 401Databases', // added course
      'MATH 201MATH 201 name', // mandatory, not chosen yet
      'CSEN 402Networks', // eligible
      'DMET 502Graphics',
    ]);
    expect(within(rowOf('CSEN 301')).getByText('Mandatory: failed')).toBeTruthy();
    expect(within(rowOf('CSEN 401')).getByText('Added')).toBeTruthy();
    expect(within(rowOf('CSEN 402')).getByText('Eligible: Core, semester 5')).toBeTruthy();
    expect(within(rowOf('CSEN 402')).getByText('Prerequisites passed: CSEN 202')).toBeTruthy();
    expect(screen.getByText(/^2 in this draft/)).toBeTruthy();
  });

  it('shows the slots picked right now, and No slots yet for a course without', async () => {
    renderPanel();
    expect(within(await screen.findByText('CSEN 301').then(() => rowOf('CSEN 301'))).getByText('2 slots')).toBeTruthy();
    expect(within(rowOf('CSEN 401')).getByText('No slots yet')).toBeTruthy();
  });

  it('opens the slot picker of a course of the draft (REQ-075)', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('CSEN 401');
    await user.click(within(rowOf('CSEN 401')).getByRole('button', { name: 'Pick slots' }));
    expect(handlers.onPickSlots).toHaveBeenCalledWith('o401');
    expect(within(rowOf('CSEN 402')).queryByRole('button', { name: 'Pick slots' })).toBeNull(); // not in the draft
  });

  it('marks a mandatory course with no offering this term and offers no Add for it (REQ-061/079)', async () => {
    renderPanel({ offerings: offerings.filter((o) => o.code !== 'MATH 201') }); // MATH 201 has no offering
    await screen.findByText('MATH 201');
    expect(within(rowOf('MATH 201')).getByText('Not offered this term')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add MATH 201' }).disabled).toBe(true);
  });

  it('keeps Pick slots in its own column, the same one on every row', async () => {
    renderPanel();
    await screen.findByText('CSEN 401');
    const pickColumn = (code) => {
      const cells = within(rowOf(code)).getAllByRole('cell');
      return cells.findIndex((cell) => within(cell).queryByRole('button', { name: 'Pick slots' }));
    };
    expect(pickColumn('CSEN 301')).toBe(4);
    expect(pickColumn('CSEN 401')).toBe(4);
  });

  it('says when a course of the draft is no longer offered', async () => {
    getDraftCourses.mockResolvedValue(others({ courses: [added({ offered: false })] }));
    renderPanel();
    expect(within(await screen.findByText('CSEN 401').then(() => rowOf('CSEN 401'))).getByText('Not offered')).toBeTruthy();
  });

  it('shows only the courses of the draft, or only the others, and searches by code or name', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('CSEN 301');
    await user.click(screen.getByRole('combobox', { name: 'Show' }));
    await user.click(await screen.findByRole('option', { name: 'Not in this draft' }));
    await waitFor(() => expect(screen.queryByText('CSEN 401')).toBeNull());
    expect(screen.getByText('CSEN 402')).toBeTruthy();
    await user.type(screen.getByPlaceholderText('Search by code or name'), 'graph');
    await waitFor(() => expect(screen.queryByText('CSEN 402')).toBeNull());
    expect(screen.getByText('DMET 502')).toBeTruthy();
  });

  it('is read-only when the schedule is not an open draft', async () => {
    getAdvisingCourses.mockResolvedValue(mandatory({ isEditable: false }));
    getDraftCourses.mockResolvedValue(others({ isEditable: false }));
    renderPanel();
    expect(await screen.findByText(/can only be added or removed while the schedule is an open draft/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add CSEN 402' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Remove CSEN 401' }).disabled).toBe(true);
    expect(within(rowOf('CSEN 401')).getByRole('button', { name: 'View slots' })).toBeTruthy();
  });

  it('shows an error with a way to try again', async () => {
    getDraftCourses.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    const user = userEvent.setup();
    renderPanel();
    expect(await screen.findByText('Server down')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('CSEN 402')).toBeTruthy();
  });

  it('says so when there is nothing to list', async () => {
    getAdvisingCourses.mockResolvedValue(mandatory({ candidates: [] }));
    getDraftCourses.mockResolvedValue(others({ courses: [], eligible: [] }));
    renderPanel();
    expect(await screen.findByText('No courses')).toBeTruthy();
  });
});

describe('REQ-063 adding and removing a mandatory course', () => {
  it('Add saves the choice at once, then the draft lists it for its slots', async () => {
    const user = userEvent.setup();
    saveMandatoryCourses.mockResolvedValue(
      mandatory({ candidates: [candidate('CSEN 301', 6, { selected: true }), candidate('MATH 201', 4, { reason: 'unattended', selected: true })] }),
    );
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Add MATH 201' }));
    await waitFor(() =>
      expect(saveMandatoryCourses).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID, courseCodes: ['CSEN 301', 'MATH 201'] }),
    );
    expect(await screen.findByText('MATH 201 added. Pick its slots.')).toBeTruthy();
    expect(handlers.onCoursesChanged).toHaveBeenCalledTimes(1);
    expect(getDraftCourses).toHaveBeenCalledTimes(2); // "choose the mandatory courses first" may be lifted
    expect(screen.getByRole('button', { name: 'Remove MATH 201' })).toBeTruthy();
  });

  it('Remove asks first, says it stays mandatory, then saves without it and drops its slots', async () => {
    const user = userEvent.setup();
    saveMandatoryCourses.mockResolvedValue(mandatory({ candidates: [candidate('CSEN 301', 6), candidate('MATH 201', 4, { reason: 'unattended' })] }));
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Remove CSEN 301' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/with its 2 slots, and their seats are given back/)).toBeTruthy();
    expect(within(dialog).getByText(/It is still mandatory/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Remove course' }));
    await waitFor(() =>
      expect(saveMandatoryCourses).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID, courseCodes: [] }),
    );
    expect(handlers.onSlotsRemoved).toHaveBeenCalledWith('CSEN 301');
    expect(await screen.findByText('CSEN 301 removed from the draft.')).toBeTruthy();
  });

  it('keeps the choice and shows the server message when saving fails', async () => {
    const user = userEvent.setup();
    saveMandatoryCourses.mockRejectedValue({ response: { data: { message: 'Only a draft can be edited' } } });
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Add MATH 201' }));
    expect(await screen.findByText('Only a draft can be edited')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add MATH 201' })).toBeTruthy();
    expect(handlers.onCoursesChanged).not.toHaveBeenCalled();
  });

  it('shows the courses taken out by an approved removal', async () => {
    getAdvisingCourses.mockResolvedValue(mandatory({ removedCourses: [{ courseCode: 'PHYS 101' }] }));
    renderPanel();
    expect(await screen.findByText(/Removed from the mandatory courses of this term: PHYS 101/)).toBeTruthy();
  });
});

describe('REQ-071 adding an eligible course and REQ-072 removing a course', () => {
  it('Add puts the eligible course in the draft and says to pick its slots', async () => {
    const user = userEvent.setup();
    addDraftCourse.mockResolvedValue(
      others({ courses: [added(), added({ courseCode: 'CSEN 402', courseName: 'Networks' })], eligible: [eligible[1]] }),
    );
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Add CSEN 402' }));
    await waitFor(() =>
      expect(addDraftCourse).toHaveBeenCalledWith(STUDENT_ID, { termId: TERM_ID, courseCode: 'CSEN 402' }),
    );
    expect(await screen.findByText('CSEN 402 added. Pick its slots.')).toBeTruthy();
    expect(handlers.onCoursesChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Remove CSEN 402' })).toBeTruthy();
  });

  it('waits for the mandatory courses: says why and offers no Add for the eligible courses', async () => {
    const reason = 'Choose the mandatory courses first: MATH 201. Include them or request their removal';
    getDraftCourses.mockResolvedValue(others({ addBlockedReason: reason }));
    renderPanel();
    expect(await screen.findByText(reason)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add CSEN 402' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Add MATH 201' }).disabled).toBe(false); // the mandatory one can be added
  });

  it('shows the way the server refuses a course', async () => {
    const user = userEvent.setup();
    addDraftCourse.mockRejectedValue({ response: { data: { message: 'Adding CSEN 402 would make 40 hours' } } });
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Add CSEN 402' }));
    expect(await screen.findByText('Adding CSEN 402 would make 40 hours')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add CSEN 402' })).toBeTruthy();
  });

  it('Remove asks first, then removes the course with its slots and hands over the draft', async () => {
    const user = userEvent.setup();
    const draft = { schedule: { entries: [] } };
    removeDraftCourse.mockResolvedValue({ ...others({ courses: [] }), draft });
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Remove CSEN 401' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/You can add it again later/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Remove course' }));
    await waitFor(() => expect(removeDraftCourse).toHaveBeenCalledWith(STUDENT_ID, 'CSEN 401', { termId: TERM_ID }));
    expect(handlers.onDraftChanged).toHaveBeenCalledWith(draft);
  });

  it('can be cancelled before anything is removed', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Remove CSEN 401' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(removeDraftCourse).not.toHaveBeenCalled();
  });

  it('waits for unsaved slot picks to be saved before removing an added course', async () => {
    renderPanel({ dirty: true });
    await screen.findByText('CSEN 401');
    expect(screen.getByRole('button', { name: 'Remove CSEN 401' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Remove CSEN 301' }).disabled).toBe(false); // a mandatory one is local
  });

  it('explains the bachelor term', async () => {
    getDraftCourses.mockResolvedValue(others({ bachelorTerm: { courseCodes: ['CSEN 601'] } }));
    renderPanel();
    expect(await screen.findByText(/This is the student's bachelor term.*CSEN 601/)).toBeTruthy();
  });
});

describe('REQ-073 credit-hours summary', () => {
  it('counts the chosen mandatory courses, the added courses and the picked slots once each', async () => {
    renderPanel();
    await screen.findByText('CSEN 301');
    // CSEN 301 (6, chosen and picked) + CSEN 401 (6, added) = 12
    expect(cardValue('Selected hours').getByText('12')).toBeTruthy();
  });

  it('warns when the schedule goes over the allowed hours', async () => {
    getAdvisingCourses.mockResolvedValue(mandatory({ allowedHours: 8 }));
    renderPanel();
    expect(await screen.findByText('Over the allowed hours')).toBeTruthy();
    expect(screen.getByText(/before the schedule can be marked ready/)).toBeTruthy();
  });
});

describe('REQ-064 request the removal of a mandatory course', () => {
  async function openForm(user) {
    renderPanel();
    await screen.findByText('CSEN 301');
    await user.click(within(rowOf('CSEN 301')).getByRole('button', { name: 'Request removal' }));
    return screen.findByRole('form', { name: 'Request removal of CSEN 301' });
  }

  it('sends the reason and note, then loads the mandatory courses again', async () => {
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

  it('can be cancelled', async () => {
    const user = userEvent.setup();
    const form = await openForm(user);
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
    expect(requestMandatoryRemoval).not.toHaveBeenCalled();
  });

  it('shows a waiting request instead of the button, and Request again after a rejection', async () => {
    getAdvisingCourses.mockResolvedValue(
      mandatory({
        candidates: [
          candidate('CSEN 301', 6, { removalRequest: { id: 'r1', status: 'pending' } }),
          candidate('MATH 201', 4, { removalRequest: { id: 'r2', status: 'rejected' } }),
        ],
      }),
    );
    renderPanel();
    expect(await screen.findByText('Removal pending')).toBeTruthy();
    expect(within(rowOf('CSEN 301')).queryByRole('button', { name: 'Request removal' })).toBeNull();
    expect(within(rowOf('MATH 201')).getByText('Removal rejected')).toBeTruthy();
    expect(within(rowOf('MATH 201')).getByRole('button', { name: 'Request again' })).toBeTruthy();
  });

  it('is for advisors only: a coordinator sees no request button', async () => {
    useAuth.mockReturnValue({ user: { role: 'coordinator' } });
    renderPanel();
    await screen.findByText('CSEN 301');
    expect(screen.queryByRole('button', { name: 'Request removal' })).toBeNull();
  });
});
