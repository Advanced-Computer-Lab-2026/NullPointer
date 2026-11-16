import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DraftEditorPage from '../src/pages/advisingSchedules/DraftEditorPage';
import { NotifyProvider } from '../src/ui';
import { getAdvisingCourses, getDraftCourses, saveMandatoryCourses } from '../src/api/advisingCourses';
import {
  getDraft,
  saveDraft,
  markReady,
  processSchedule,
  getOfferingSlots,
  getValidation,
  reopenSchedule,
} from '../src/api/advisingSchedules';

// REQ-074/075/076/077/078/079/080/081/082: the advisor's draft schedule editor.
vi.mock('../src/api/advisingSchedules', () => ({
  getDraft: vi.fn(),
  saveDraft: vi.fn(),
  markReady: vi.fn(),
  processSchedule: vi.fn(),
  getOfferingSlots: vi.fn(),
  getValidation: vi.fn(),
  reopenSchedule: vi.fn(),
}));
// The courses panel (REQ-063/070/071/072/073) loads its own data; it has its own test (draftCoursesPanel.test.jsx).
// Here CSEN 301 is a course of the draft, so its row offers Pick slots.
vi.mock('../src/api/advisingCourses', () => ({
  getAdvisingCourses: vi.fn(),
  saveMandatoryCourses: vi.fn(),
  getDraftCourses: vi.fn(),
  addDraftCourse: vi.fn(),
  removeDraftCourse: vi.fn(),
}));
vi.mock('../src/hooks/useAuth', () => ({ default: () => ({ user: { role: 'advisor' } }) }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const VERSION = '2026-10-06T22:00:00.000Z';
const TERM_ID = '64b0000000000000000000a1';
const slot = (id, type, groupNumber, day, startTime, endTime, remainingCapacity = 26) => ({
  id,
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  room: 'H13',
  maxCapacity: 30,
  remainingCapacity,
});
const LECTURE_1 = slot('s1', 'lecture', 1, 'Saturday', '08:15', '09:45');
const LECTURE_2 = slot('s2', 'lecture', 2, 'Sunday', '08:15', '09:45');
const FULL_LAB = slot('s3', 'lab', 1, 'Monday', '10:00', '11:30', 0);
const CLASHING_LAB = slot('s4', 'lab', 2, 'Saturday', '09:00', '10:30');
const asOffered = (s, overrides = {}) => ({
  ...s,
  isFull: s.remainingCapacity <= 0,
  isAssigned: false,
  week: null,
  ...overrides,
});
// GET .../draft/offerings/o1 (REQ-075), read fresh by the slot picker
const offeringSlots = (slots = [LECTURE_1, LECTURE_2, FULL_LAB, CLASHING_LAB].map((s) => asOffered(s))) => ({
  offering: { id: 'o1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 },
  needs: null,
  slots,
});
const mandatoryCourses = (overrides = {}) => ({
  isEditable: true,
  allowedHours: 34,
  candidates: [],
  removedCourses: [],
  bachelorProject: null,
  ...overrides,
});
const draftCourses = (overrides = {}) => ({
  isEditable: true,
  courses: [{ courseCode: 'CSEN 301', courseName: 'Data Structures', creditHours: 6, offered: true, added: true }],
  eligible: [],
  addBlockedReason: null,
  bachelorTerm: null,
  ...overrides,
});

const draft = (entries = [], overrides = {}) => ({
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
  term: { id: TERM_ID, season: 'Winter', academicYear: '2026/2027' },
  isOpen: true,
  schedule: {
    status: 'draft',
    isEditable: true,
    chosenCourses: ['CSEN 301'], // REQ-071/075: the courses that get slots
    entries,
    version: VERSION,
    updatedAt: VERSION,
    ...overrides,
  },
  offerings: [
    {
      id: 'o1',
      code: 'CSEN 301',
      name: 'Data Structures',
      creditHours: 6,
      instructors: [],
      slots: [LECTURE_1, LECTURE_2, FULL_LAB, CLASHING_LAB],
    },
  ],
  readiness: { canMarkReady: false, canProcess: false, issues: [] },
});
const picked = [{ offeringId: 'o1', slotId: 's1', week: null }];

const renderPage = () =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={['/advising-schedules/64-10001/draft']}>
        <Routes>
          <Route path="/advising-schedules/:studentId/draft" element={<DraftEditorPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  getAdvisingCourses.mockResolvedValue(mandatoryCourses());
  getDraftCourses.mockResolvedValue(draftCourses());
  getOfferingSlots.mockResolvedValue(offeringSlots());
});

// The courses panel loads after the page itself, so its first button may take a moment under a full test run.
const findPickSlots = () => screen.findByRole('button', { name: 'Pick slots' }, { timeout: 4000 });

// Opens CSEN 301's slot picker from the courses list, assigns its lecture 1 and closes the picker (REQ-075/076).
async function assignLecture1() {
  fireEvent.click(await findPickSlots());
  const dialog = await screen.findByRole('dialog');
  fireEvent.click((await within(dialog).findAllByRole('button', { name: 'Assign' }))[0]);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

describe('REQ-063/071/075 the courses of the draft, then their slots', () => {
  it('lists the courses first and opens the slot picker of a course from its row', async () => {
    getDraft.mockResolvedValue(draft());
    renderPage();
    fireEvent.click(await findPickSlots());
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('CSEN 301 Data Structures')).toBeTruthy();
    expect(getOfferingSlots).toHaveBeenCalledWith('64-10001', 'o1');
    expect(screen.getByText(/Nothing assigned yet\. Use Pick slots next to a course above/)).toBeTruthy();
  });

  it('removing a mandatory course also drops its picked slots', async () => {
    getDraft.mockResolvedValue(draft(picked));
    const csen301 = {
      courseCode: 'CSEN 301',
      courseName: 'Data Structures',
      creditHours: 6,
      reason: 'failed',
      selected: true,
      removalRequest: null,
    };
    getAdvisingCourses.mockResolvedValue(mandatoryCourses({ candidates: [csen301] }));
    getDraftCourses.mockResolvedValue(draftCourses({ courses: [] }));
    saveMandatoryCourses.mockResolvedValue(mandatoryCourses({ candidates: [{ ...csen301, selected: false }] }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove CSEN 301' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove course' }));
    expect(await screen.findByText(/Nothing assigned yet/)).toBeTruthy();
    expect(screen.getByText('Unsaved changes')).toBeTruthy(); // the save gives the seat back
  });
});

describe('REQ-074 draft editor page', () => {
  it('picks a slot, shows unsaved changes and saves with the loaded version', async () => {
    getDraft.mockResolvedValue(draft());
    saveDraft.mockResolvedValue(draft(picked));
    renderPage();

    expect(await screen.findByText('Edit draft schedule')).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save draft' });
    expect(save.disabled).toBe(true);

    await assignLecture1();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(save);

    await waitFor(() =>
      expect(saveDraft).toHaveBeenCalledWith('64-10001', {
        termId: TERM_ID,
        entries: picked,
        version: VERSION,
      }),
    );
    expect(await screen.findByText(/Draft saved/)).toBeTruthy();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('shows the server message when saving fails (for example, the last seat was taken)', async () => {
    getDraft.mockResolvedValue(draft());
    saveDraft.mockRejectedValue({
      response: { data: { message: 'CSEN 301 lecture 1 (Saturday 08:15) has no seats left' } },
    });
    renderPage();
    await assignLecture1();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText(/has no seats left/)).toBeTruthy();
  });

  it('is read-only when the schedule is no longer a draft', async () => {
    getDraft.mockResolvedValue(draft([], { status: 'processed', isEditable: false }));
    renderPage();
    expect(await screen.findByText(/This schedule is processed \(final\)/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save draft' }).disabled).toBe(true);
  });

  it('shows why the draft cannot be opened, with a retry', async () => {
    getDraft.mockRejectedValue({ response: { data: { message: 'Create a draft first' } } });
    renderPage();
    expect(await screen.findByText('Create a draft first')).toBeTruthy();
    expect(screen.getByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });
});

describe('REQ-075/076/077/078 slots and seats', () => {
  it('does not let a slot that overlaps an assigned one be picked (REQ-076)', async () => {
    getDraft.mockResolvedValue(draft(picked));
    getOfferingSlots.mockResolvedValue(
      offeringSlots([asOffered(LECTURE_1, { isAssigned: true }), asOffered(CLASHING_LAB)]),
    );
    renderPage();
    fireEvent.click(await findPickSlots());
    const dialog = await screen.findByRole('dialog');
    const assign = await within(dialog).findByRole('button', { name: 'Assign' }); // only the lab is not picked
    expect(assign.disabled).toBe(true);
  });

  it('opens a course and lists its slots with the seats left, then assigns one (REQ-075/076)', async () => {
    getDraft.mockResolvedValue(draft());
    getOfferingSlots.mockResolvedValue({
      offering: { id: 'o1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 },
      needs: {
        lecture: { weekly: 1, alternating: 0 },
        tutorial: { weekly: 0, alternating: 0 },
        lab: { weekly: 1, alternating: 0 },
      },
      slots: [
        { ...LECTURE_1, isFull: false, isAssigned: false, week: null },
        { ...FULL_LAB, isFull: true, isAssigned: false, week: null },
      ],
    });
    renderPage();
    fireEvent.click(await findPickSlots());
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('26 of 30')).toBeTruthy();
    expect(within(dialog).getByText('Full (30)')).toBeTruthy();
    expect(within(dialog).getByText(/needs 1 weekly lecture, 1 weekly lab/)).toBeTruthy();
    expect(getOfferingSlots).toHaveBeenCalledWith('64-10001', 'o1');

    const assignButtons = within(dialog).getAllByRole('button', { name: 'Assign' });
    expect(assignButtons[1].disabled).toBe(true); // the full lab
    fireEvent.click(assignButtons[0]);
    expect(within(dialog).getByRole('button', { name: 'Remove' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('keeps week A or B when an every-other-week slot is changed (REQ-077)', async () => {
    const weekA = [{ offeringId: 'o1', slotId: 's1', week: 'A' }];
    getDraft.mockResolvedValue(draft(weekA));
    getOfferingSlots.mockResolvedValue({
      offering: { id: 'o1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 },
      needs: null,
      slots: [
        { ...LECTURE_1, isFull: false, isAssigned: true, week: 'A' },
        { ...LECTURE_2, isFull: false, isAssigned: false, week: null },
      ],
    });
    saveDraft.mockResolvedValue(draft([{ offeringId: 'o1', slotId: 's2', week: 'A' }]));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Switch to this' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(saveDraft).toHaveBeenCalledWith('64-10001', {
        termId: TERM_ID,
        entries: [{ offeringId: 'o1', slotId: 's2', week: 'A' }],
        version: VERSION,
      }),
    );
  });

  it('changes an assigned slot to another one of the same type (REQ-077)', async () => {
    getDraft.mockResolvedValue(draft(picked));
    getOfferingSlots.mockResolvedValue({
      offering: { id: 'o1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 },
      needs: null,
      slots: [
        { ...LECTURE_1, isFull: false, isAssigned: true, week: null },
        { ...LECTURE_2, isFull: false, isAssigned: false, week: null },
        { ...FULL_LAB, isFull: true, isAssigned: false, week: null },
      ],
    });
    saveDraft.mockResolvedValue(draft([{ offeringId: 'o1', slotId: 's2', week: null }]));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Change CSEN 301 lecture')).toBeTruthy();
    expect(within(dialog).queryByText('Full (30)')).toBeNull(); // only lectures are listed
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch to this' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(saveDraft).toHaveBeenCalledWith('64-10001', {
        termId: TERM_ID,
        entries: [{ offeringId: 'o1', slotId: 's2', week: null }],
        version: VERSION,
      }),
    );
  });

  it('removes an assigned slot after a confirmation that its seat is given back (REQ-078)', async () => {
    getDraft.mockResolvedValue(draft(picked));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove CSEN 301 Lecture 1' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove CSEN 301 lecture 1?')).toBeTruthy();
    expect(within(dialog).getByText(/its seat is given back/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(screen.getByText(/Nothing assigned yet/)).toBeTruthy();
  });

  it('keeps the slot when the removal is cancelled', async () => {
    getDraft.mockResolvedValue(draft(picked));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove its slots' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove the slots of CSEN 301?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(screen.queryByText(/Nothing assigned yet/)).toBeNull();
  });
});

describe('REQ-079/080 validation and mark ready', () => {
  it('lists the validation issues by group and keeps the button disabled', async () => {
    getDraft.mockResolvedValue({
      ...draft(picked),
      readiness: {
        canMarkReady: false,
        issues: [
          { code: 'MISSING_SLOT', message: 'CSEN 301 has no lab assigned' },
          {
            code: 'PREREQUISITE',
            message: 'CSEN 301 needs CSEN 202, which the student has not passed',
          },
        ],
      },
    });
    renderPage();
    expect(await screen.findByText('CSEN 301 has no lab assigned')).toBeTruthy();
    expect(screen.getByText('Missing required slots (1)')).toBeTruthy();
    expect(screen.getByText('Prerequisites (1)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark ready for review' }).disabled).toBe(true);
  });

  it('checks the saved schedule again on demand', async () => {
    getDraft.mockResolvedValue(draft(picked));
    getValidation.mockResolvedValue({
      canMarkReady: false,
      issues: [{ code: 'CREDIT_HOURS', message: '36 credit hours picked, but at most 34' }],
      checkedAt: VERSION,
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('36 credit hours picked, but at most 34')).toBeTruthy();
    expect(getValidation).toHaveBeenCalledWith('64-10001');
  });

  it('asks for confirmation, then marks the saved draft ready with its version', async () => {
    getDraft.mockResolvedValue({ ...draft(picked), readiness: { canMarkReady: true, issues: [] } });
    markReady.mockResolvedValue({
      ...draft(picked, { status: 'ready_for_review', isEditable: false }),
      readiness: { canMarkReady: false, canProcess: true, issues: [] },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark ready for review' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark ready' }));
    await waitFor(() =>
      expect(markReady).toHaveBeenCalledWith('64-10001', { termId: TERM_ID, version: VERSION }),
    );
    expect(await screen.findByText(/The student can now see this schedule/)).toBeTruthy();
    expect(screen.getByText(/so it can no longer be edited here/)).toBeTruthy();
  });

  it('shows the notes that do not block the schedule, such as a mandatory course not offered this term', async () => {
    getDraft.mockResolvedValue({
      ...draft(picked),
      readiness: {
        canMarkReady: true,
        issues: [],
        notes: [{ code: 'MANDATORY_NOT_OFFERED', message: 'MATH 501 is mandatory but has no published offering in this term, so it cannot be taken now' }],
      },
    });
    renderPage();
    expect(await screen.findByText('Not required this term')).toBeTruthy();
    expect(screen.getByText(/MATH 501 is mandatory but has no published offering/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark ready for review' }).disabled).toBe(false);
  });

  it('needs unsaved changes to be saved first', async () => {
    getDraft.mockResolvedValue({ ...draft(), readiness: { canMarkReady: true, issues: [] } });
    renderPage();
    await assignLecture1();
    expect(screen.getByText(/Save your changes first/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark ready for review' }).disabled).toBe(true);
  });
});

describe('REQ-081 process the schedule', () => {
  const reviewed = () => ({
    ...draft(picked, { status: 'ready_for_review', isEditable: false }),
    readiness: { canMarkReady: false, canProcess: true, issues: [] },
  });

  it('asks for confirmation, then processes the reviewed schedule with its version', async () => {
    getDraft.mockResolvedValue(reviewed());
    processSchedule.mockResolvedValue(
      draft(picked, {
        status: 'processed',
        isEditable: false,
        processedAt: '2026-10-07T12:00:00.000Z',
      }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Process schedule' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Process' }));
    await waitFor(() =>
      expect(processSchedule).toHaveBeenCalledWith('64-10001', {
        termId: TERM_ID,
        version: VERSION,
      }),
    );
    expect(await screen.findByText(/Schedule processed/)).toBeTruthy();
    expect(screen.getByText(/This schedule is processed \(final\)/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Process schedule' })).toBeNull();
  });

  it('does not show the process button on a draft', async () => {
    getDraft.mockResolvedValue({ ...draft(picked), readiness: { canMarkReady: true, issues: [] } });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Mark ready for review' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Process schedule' })).toBeNull();
  });
});

describe('REQ-082 reopen a processed schedule', () => {
  const processed = () =>
    draft(picked, { status: 'processed', isEditable: false, canReopen: true });

  it('requires a reason, then reopens with the loaded version', async () => {
    getDraft.mockResolvedValue(processed());
    reopenSchedule.mockResolvedValue(
      draft(picked, {
        reopened: { at: '2026-11-08T10:00:00.000Z', reason: 'Passed the makeup exam' },
        revision: 2,
      }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen schedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    expect(await within(dialog).findByText('Give a reason of at least 5 characters.')).toBeTruthy();
    expect(reopenSchedule).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Reason for reopening/), {
      target: { value: 'Passed the makeup exam' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    await waitFor(() =>
      expect(reopenSchedule).toHaveBeenCalledWith('64-10001', {
        termId: TERM_ID,
        version: VERSION,
        reason: 'Passed the makeup exam',
      }),
    );
    expect(await screen.findByText(/Schedule reopened/)).toBeTruthy();
    expect(screen.getByText('Reopened schedule')).toBeTruthy();
    expect(screen.getByText(/Reason: Passed the makeup exam/)).toBeTruthy();
    // the dialog closes and the schedule is a draft again
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
  });

  it('shows the server message when reopening fails', async () => {
    getDraft.mockResolvedValue(processed());
    reopenSchedule.mockRejectedValue({
      response: { data: { message: 'Only a processed schedule can be reopened' } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen schedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Reason for reopening/), {
      target: { value: 'Wrong section' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    expect(
      await within(dialog).findByText('Only a processed schedule can be reopened'),
    ).toBeTruthy();
  });

  it('after the deadline an advisor sees that only the Coordinator can reopen (no button)', async () => {
    getDraft.mockResolvedValue(
      draft(picked, { status: 'processed', isEditable: false, canReopen: false }),
    );
    renderPage();
    expect(await screen.findByText(/only the Coordinator can reopen this schedule/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reopen schedule' })).toBeNull();
  });

  it('tells an advisor that only the Coordinator can edit a reopened draft after the deadline', async () => {
    getDraft.mockResolvedValue(
      draft(picked, {
        isEditable: false,
        reopened: { at: '2026-11-08T10:00:00.000Z', reason: 'Passed the makeup exam' },
      }),
    );
    renderPage();
    expect(
      await screen.findByText(/only the Coordinator can edit a reopened schedule/),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save draft' }).disabled).toBe(true);
  });

  it('is not offered before the schedule is processed', async () => {
    getDraft.mockResolvedValue(draft(picked));
    renderPage();
    await screen.findByText('Edit draft schedule');
    expect(screen.queryByRole('button', { name: 'Reopen schedule' })).toBeNull();
  });
});

describe('auto-save', () => {
  it('saves a change by itself a moment later, without a pop-up message', async () => {
    getDraft.mockResolvedValue(draft());
    saveDraft.mockResolvedValue(draft(picked));
    renderPage();
    await assignLecture1();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    await waitFor(
      () =>
        expect(saveDraft).toHaveBeenCalledWith('64-10001', {
          termId: TERM_ID,
          entries: picked,
          version: VERSION,
        }),
      { timeout: 3500 },
    );
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull());
    expect(screen.queryByText(/Draft saved/)).toBeNull();
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('does not save by itself when nothing changed or the draft is read-only', async () => {
    getDraft.mockResolvedValue(draft(picked, { isEditable: false }));
    renderPage();
    await screen.findByText(/can no longer be edited/);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('shows why an auto-save failed and does not retry the same change', async () => {
    getDraft.mockResolvedValue(draft());
    saveDraft.mockRejectedValue({
      response: { data: { message: 'CSEN 301 lecture 1 (Saturday 08:15) has no seats left' } },
    });
    renderPage();
    await assignLecture1();
    expect(
      await screen.findByText(/Could not save automatically\. CSEN 301 lecture 1/, undefined, {
        timeout: 3500,
      }),
    ).toBeTruthy();
    expect(screen.getByText('Not saved: check the message and try again')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });
});
