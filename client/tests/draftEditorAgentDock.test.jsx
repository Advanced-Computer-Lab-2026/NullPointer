import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DraftEditorPage from '../src/pages/advisingSchedules/DraftEditorPage';
import { NotifyProvider } from '../src/ui';
import { getAdvisingCourses, getDraftCourses } from '../src/api/advisingCourses';
import { getDraft } from '../src/api/advisingSchedules';
import { getConversation } from '../src/api/scheduleAgent';
import { PANEL_WIDTH, PAGE_MIN_WIDTH, clampPanelWidth } from '../src/components/scheduleAgent/panelWidth';

// Schedule agent window docked in the draft editor: from sm up the page and the window share the screen. The page gets
// a right margin equal to the window's width, follows it while the advisor resizes, and gets it back on close.

vi.mock('../src/api/advisingSchedules', () => ({
  getDraft: vi.fn(),
  saveDraft: vi.fn(),
  markReady: vi.fn(),
  processSchedule: vi.fn(),
  getOfferingSlots: vi.fn(),
  getValidation: vi.fn(),
  reopenSchedule: vi.fn(),
}));
vi.mock('../src/api/advisingCourses', () => ({
  getAdvisingCourses: vi.fn(),
  saveMandatoryCourses: vi.fn(),
  getDraftCourses: vi.fn(),
  addDraftCourse: vi.fn(),
  removeDraftCourse: vi.fn(),
}));
vi.mock('../src/api/scheduleAgent', () => ({
  askAgent: vi.fn(),
  autoBuildDraft: vi.fn(),
  clearConversation: vi.fn(),
  decideAgentAction: vi.fn(),
  getConversation: vi.fn(),
}));
vi.mock('../src/hooks/useAuth', () => ({ default: () => ({ user: { role: 'advisor' } }) }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const draft = {
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
  term: { id: 't1', season: 'Winter', academicYear: '2026/2027' },
  isOpen: true, // the agent is offered while the term is open for advising
  schedule: {
    status: 'draft',
    isEditable: true,
    chosenCourses: [],
    entries: [],
    version: '2026-10-06T22:00:00.000Z',
    updatedAt: '2026-10-06T22:00:00.000Z',
  },
  offerings: [],
  readiness: { canMarkReady: false, canProcess: false, issues: [] },
};

// A screen from the sm breakpoint up (wide = true) or a phone (wide = false).
const realMatchMedia = window.matchMedia;
function screenIs(wide) {
  window.matchMedia = (query) => ({
    matches: wide && /min-width/.test(query),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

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

// The page's content box (it holds the page header) and its right margin.
const pageBox = () =>
  screen.getByRole('heading', { name: 'Edit draft schedule' }).closest('[data-agent-page]');
const margin = () => getComputedStyle(pageBox()).marginRight;
const transition = () => getComputedStyle(pageBox()).transition;

async function openAgent() {
  fireEvent.click(await screen.findByRole('button', { name: 'Ask the agent' }));
  await screen.findByText('Ahmed Hassan · Winter 2026/2027');
}

beforeEach(() => {
  vi.clearAllMocks();
  getDraft.mockResolvedValue(draft);
  getAdvisingCourses.mockResolvedValue({
    isEditable: true,
    allowedHours: 34,
    candidates: [],
    removedCourses: [],
    bachelorProject: null,
  });
  getDraftCourses.mockResolvedValue({
    isEditable: true,
    courses: [],
    eligible: [],
    addBlockedReason: null,
    bachelorTerm: null,
  });
  getConversation.mockResolvedValue({
    id: 'c1',
    student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
    term: { id: 't1', label: 'Winter 2026/2027' },
    agentAvailable: true,
    messages: [],
    pendingAction: null,
  });
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

describe('the agent window shares the screen with the draft editor', () => {
  it('gives the page a margin equal to the window width, follows every resize and resets on close', async () => {
    screenIs(true);
    renderPage();
    await screen.findByRole('heading', { name: 'Edit draft schedule' });
    expect(margin()).toBe('0px');

    await openAgent();
    await waitFor(() => expect(margin()).toBe(`${PANEL_WIDTH.DEFAULT}px`));
    expect(transition()).toMatch(/margin-right/); // opening is animated

    const edge = screen.getByRole('separator', { name: 'Resize the schedule agent' });
    // the keyboard: one step wider, then one step narrower
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(margin()).toBe(`${PANEL_WIDTH.DEFAULT + PANEL_WIDTH.KEY_STEP}px`);
    expect(edge.getAttribute('aria-valuenow')).toBe(String(PANEL_WIDTH.DEFAULT + PANEL_WIDTH.KEY_STEP));
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(margin()).toBe(`${PANEL_WIDTH.DEFAULT}px`);

    // a drag: the margin follows the pointer live, with no animation while dragging
    fireEvent.pointerDown(edge, { clientX: window.innerWidth - PANEL_WIDTH.DEFAULT });
    expect(transition()).toBe('none');
    act(() => {
      edge.dispatchEvent(new MouseEvent('pointermove', { clientX: window.innerWidth - 500 }));
    });
    expect(margin()).toBe('500px');
    act(() => {
      edge.dispatchEvent(new MouseEvent('pointerup'));
    });
    expect(transition()).toMatch(/margin-right/);

    // a double click puts it back to its normal width
    fireEvent.doubleClick(edge);
    expect(margin()).toBe(`${PANEL_WIDTH.DEFAULT}px`);

    fireEvent.click(screen.getByRole('button', { name: 'Close the schedule agent' }));
    expect(margin()).toBe('0px');
  });

  it('keeps the min and max widths, and the page always keeps its room', async () => {
    screenIs(true);
    renderPage();
    await openAgent();
    const edge = screen.getByRole('separator', { name: 'Resize the schedule agent' });

    // narrowest: never below the minimum
    act(() => {
      fireEvent.pointerDown(edge);
      edge.dispatchEvent(new MouseEvent('pointermove', { clientX: window.innerWidth - 10 }));
      edge.dispatchEvent(new MouseEvent('pointerup'));
    });
    expect(margin()).toBe(`${PANEL_WIDTH.MIN}px`);

    // widest: never more than the maximum, and never so wide that the page keeps less than its minimum room
    act(() => {
      fireEvent.pointerDown(edge);
      edge.dispatchEvent(new MouseEvent('pointermove', { clientX: 0 }));
      edge.dispatchEvent(new MouseEvent('pointerup'));
    });
    const widest = Math.min(PANEL_WIDTH.MAX, window.innerWidth - PAGE_MIN_WIDTH);
    expect(margin()).toBe(`${widest}px`);
    expect(window.innerWidth - widest).toBeGreaterThanOrEqual(PAGE_MIN_WIDTH);
  });

  it('counts the side navigation: the page keeps its room beside the window on any screen', () => {
    // a 1366px screen, the page starting after a 256px navigation and its 24px padding
    expect(clampPanelWidth(2000, 280, 1366)).toBe(1366 - 280 - PAGE_MIN_WIDTH);
    expect(clampPanelWidth(2000, 0, 1920)).toBe(PANEL_WIDTH.MAX);
    expect(clampPanelWidth(100, 280, 1366)).toBe(PANEL_WIDTH.MIN);
  });

  it('on a phone the window covers the page as before: no margin', async () => {
    screenIs(false);
    renderPage();
    await openAgent();
    expect(margin()).toBe('0px');
  });
});
