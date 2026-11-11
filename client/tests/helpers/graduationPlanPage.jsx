import { expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import NewGraduationPlanPage from '../../src/pages/graduationPlans/NewGraduationPlanPage';
import { NotifyProvider } from '../../src/ui';

// Shared data and helpers for the graduation plan page tests (REQ-103 to 106). The API modules are mocked by every
// test file itself (vi.mock must be in the file); this file only holds plain data and rendering helpers.

// Three remaining courses: 801 (Winter or Spring), 802 (Spring or Summer, needs 801), 803 (Winter only, failed).
export const HISTORY = {
  student: { fullName: 'Ahmed Hassan', studentId: '64-10001', currentSemester: 8 },
  remainingNote: null,
  remainingCourses: [
    {
      code: 'CSEN 801',
      name: 'Machine Learning',
      creditHours: 6,
      prerequisites: [],
      offeringSeasons: ['Winter', 'Spring'],
      status: 'not_taken',
    },
    {
      code: 'CSEN 802',
      name: 'Computer Vision',
      creditHours: 6,
      prerequisites: ['CSEN 801'],
      offeringSeasons: ['Spring', 'Summer'],
      status: 'not_taken',
    },
    {
      code: 'CSEN 803',
      name: 'Seminar',
      creditHours: 4,
      prerequisites: [],
      offeringSeasons: ['Winter'],
      status: 'failed',
    },
  ],
};

// The terms ahead of the student, each with its credit-hour limit, as GET /graduation-plans/terms/:studentId sends them.
export const PLAN_TERMS = [
  { season: 'Summer', semester: 8, limit: 10 },
  { season: 'Winter', semester: 9, limit: 24 },
  { season: 'Spring', semester: 10, limit: 24 },
  { season: 'Summer', semester: 10, limit: 12 },
];

// The draft the advisor saved before: 801 in Winter 9, 802 in Spring 10, 803 left out.
export const SAVED = {
  _id: 'p1',
  status: 'draft',
  updatedAt: '2026-11-05T09:30:00.000Z',
  terms: [
    { order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 },
    { order: 2, season: 'Spring', semester: 10, courseCodes: ['CSEN 802'], creditHours: 6 },
  ],
};

export const serverError = (message, status = 400) =>
  new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    data: { success: false, message },
  });

export const renderPage = (url = '/graduation-plans/new') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <NotifyProvider>
        <NewGraduationPlanPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

// Types a student ID and opens that student's plan page. The page is ready when its main button shows: "Create plan"
// (the assign panel is open at once) or "Update plan" (a saved draft: the panel is closed until that button is pressed).
export async function loadCourses(studentId = '64-10001') {
  fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: studentId } });
  fireEvent.click(screen.getByRole('button', { name: 'Go to graduation plan' }));
  await screen.findByRole('button', { name: /^(Create plan|Update plan)$/ });
}

// For a saved draft: presses "Update plan", which only opens the assign panel (nothing is saved).
export async function openUpdate() {
  fireEvent.click(screen.getByRole('button', { name: 'Update plan' }));
  // CSEN 801 is also the prerequisite of CSEN 802, so wait for the course's own select instead of its code.
  await screen.findByRole('combobox', { name: 'Term for CSEN 801' });
}

// For a new plan: presses "Create plan", which only opens the assign panel (nothing is saved).
export async function openCreate() {
  fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));
  await screen.findByRole('combobox', { name: 'Term for CSEN 801' });
}

// The buttons of the open assign panel are in the "Assign the remaining courses" card: after its heading and before the
// next card ("Terms"), so not in the page header. This checks the order in the page, not the card's CSS classes.
export function expectInAssignCard(...buttonNames) {
  const heading = screen.getByRole('heading', { name: 'Assign the remaining courses' });
  const nextCard = screen.getByRole('heading', { name: 'Terms' });
  const isInside = (button) =>
    Boolean(heading.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) &&
    Boolean(button.compareDocumentPosition(nextCard) & Node.DOCUMENT_POSITION_FOLLOWING);

  for (const name of buttonNames) {
    // "Cancel" is also the Cancel of the student form, so look at every button with that name.
    const buttons = screen.getAllByRole('button', { name });
    expect(buttons.some(isInside), `${name} is in the assign card`).toBe(true);
  }
}

// The Cancel of the open assign panel: the second Cancel on the page (the first belongs to the student form).
export const panelCancel = () => screen.getAllByRole('button', { name: 'Cancel' })[1];

// Chooses a term (for example "Winter 9") in the select of one course, through MUI's combobox and listbox.
export function assign(code, termLabel) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: `Term for ${code}` }));
  fireEvent.click(screen.getByRole('option', { name: termLabel }));
}

// What the select of a course shows now.
export const chosenTerm = (code) =>
  screen.getByRole('combobox', { name: `Term for ${code}` }).textContent;
