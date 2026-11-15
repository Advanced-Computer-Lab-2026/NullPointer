import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DraftEditorPage from '../src/pages/advisingSchedules/DraftEditorPage';
import { getDraft, saveDraft, markReady, processSchedule } from '../src/api/advisingSchedules';

// REQ-074: the draft editor loads the saved draft, tracks unsaved changes and saves with the version.
vi.mock('../src/api/advisingSchedules', () => ({
  getDraft: vi.fn(),
  saveDraft: vi.fn(),
  markReady: vi.fn(),
  processSchedule: vi.fn(),
}));
// REQ-070: the eligible courses panel is mounted in the editor; it has its own test (eligibleCoursesPanel.test.jsx).
vi.mock('../src/api/eligibleCourses', () => ({
  getEligibleCourses: vi.fn().mockResolvedValue({ items: [], meta: null, term: null }),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));
vi.mock('../src/api/advisingCourses', () => ({
  getAdvisingCourses: vi.fn(() => new Promise(() => {})),
  saveMandatoryCourses: vi.fn(),
  getDraftCourses: vi.fn(() => new Promise(() => {})),
  addDraftCourse: vi.fn(),
  removeDraftCourse: vi.fn(),
}));

const VERSION = '2026-10-06T22:00:00.000Z';
const TERM_ID = '64b0000000000000000000a1';
const draft = (entries = [], overrides = {}) => ({
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
  term: { id: TERM_ID, season: 'Winter', academicYear: '2026/2027' },
  isOpen: true,
  schedule: {
    status: 'draft',
    isEditable: true,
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
      slots: [
        {
          id: 's1',
          type: 'lecture',
          groupNumber: 1,
          day: 'Saturday',
          startTime: '08:15',
          endTime: '09:45',
          room: 'H13',
          maxCapacity: 30,
          remainingCapacity: 26,
        },
      ],
    },
  ],
});

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/advising-schedules/64-10001/draft']}>
      <Routes>
        <Route path="/advising-schedules/:studentId/draft" element={<DraftEditorPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => vi.clearAllMocks());

describe('REQ-074 draft editor page', () => {
  it('picks a slot, shows unsaved changes and saves with the loaded version', async () => {
    getDraft.mockResolvedValue(draft());
    saveDraft.mockResolvedValue(draft([{ offeringId: 'o1', slotId: 's1', week: null }]));
    renderPage();

    expect(await screen.findByText('Edit draft schedule')).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save draft' });
    expect(save.disabled).toBe(true);

    fireEvent.click(screen.getByText('Lecture 1 · Sat 08:15–09:45 · H13'));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(save);

    await waitFor(() =>
      expect(saveDraft).toHaveBeenCalledWith('64-10001', {
        termId: TERM_ID,
        entries: [{ offeringId: 'o1', slotId: 's1', week: null }],
        version: VERSION,
      }),
    );
    expect(await screen.findByText(/Draft saved/)).toBeTruthy();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('shows the server message when saving fails', async () => {
    getDraft.mockResolvedValue(draft());
    saveDraft.mockRejectedValue({
      response: { data: { message: 'This draft was changed by someone else since you opened it' } },
    });
    renderPage();
    fireEvent.click(await screen.findByText('Lecture 1 · Sat 08:15–09:45 · H13'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText(/changed by someone else/)).toBeTruthy();
  });

  it('is read-only when the schedule is no longer a draft', async () => {
    getDraft.mockResolvedValue(draft([], { status: 'processed', isEditable: false }));
    renderPage();
    expect(await screen.findByText(/This schedule is processed \(final\)/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save draft' }).disabled).toBe(true);
  });

  it('shows why the draft cannot be opened', async () => {
    getDraft.mockRejectedValue({ response: { data: { message: 'Create a draft first' } } });
    renderPage();
    expect(await screen.findByText('Create a draft first')).toBeTruthy();
  });
});

describe('REQ-080 mark ready for review', () => {
  const picked = [{ offeringId: 'o1', slotId: 's1', week: null }];
  const ready = { canMarkReady: true, issues: [] };

  it('lists what still blocks the draft and keeps the button disabled', async () => {
    getDraft.mockResolvedValue({
      ...draft(picked),
      readiness: {
        canMarkReady: false,
        issues: [{ code: 'MISSING_SLOT', message: 'CSEN 301 has no lab assigned' }],
      },
    });
    renderPage();
    expect(await screen.findByText('CSEN 301 has no lab assigned')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark ready for review' }).disabled).toBe(true);
  });

  it('asks for confirmation, then marks the saved draft ready with its version', async () => {
    getDraft.mockResolvedValue({ ...draft(picked), readiness: ready });
    markReady.mockResolvedValue({
      ...draft(picked, { status: 'ready_for_review', isEditable: false }),
      readiness: { canMarkReady: false, issues: [] },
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

  it('needs unsaved changes to be saved first', async () => {
    getDraft.mockResolvedValue({ ...draft(), readiness: ready });
    renderPage();
    fireEvent.click(await screen.findByText('Lecture 1 · Sat 08:15–09:45 · H13'));
    expect(screen.getByText(/Save your changes first/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark ready for review' }).disabled).toBe(true);
  });
});

describe('REQ-081 process the schedule', () => {
  const picked = [{ offeringId: 'o1', slotId: 's1', week: null }];
  const reviewed = () => ({
    ...draft(picked, { status: 'ready_for_review', isEditable: false }),
    readiness: { canMarkReady: false, canProcess: true, issues: [] },
  });

  it('asks for confirmation, then processes the reviewed schedule with its version', async () => {
    getDraft.mockResolvedValue(reviewed());
    processSchedule.mockResolvedValue({
      ...draft(picked, {
        status: 'processed',
        isEditable: false,
        processedAt: '2026-10-07T12:00:00.000Z',
      }),
      readiness: { canMarkReady: false, canProcess: false, issues: [] },
    });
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
