import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AdvisingStudentsPage from '../src/pages/advisingStudents/AdvisingStudentsPage';
import { AuthContext } from '../src/context/AuthContext';
import {
  filterAdvisingStudents,
  getAdvisingStudents,
  searchAdvisingStudents,
} from '../src/api/advisingStudents';

vi.mock('../src/api/advisingStudents', () => ({
  getAdvisingStudents: vi.fn(),
  searchAdvisingStudents: vi.fn(),
  filterAdvisingStudents: vi.fn(),
}));
vi.mock('../src/api/http', () => ({
  default: { get: vi.fn() },
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const LABEL = 'Pending request type'; // the blocking step (REQ-052); shortened label in the UI revamp
const STEPS = [
  'Advisor to create the draft',
  'Advisor to complete the draft',
  'Student review or slot-change request',
  'Slot-change request decision',
  'Approval pending',
  'Student payment choice',
  'Awaiting settlement (next installment)',
  'Advisor to process the schedule',
  'Advisor to update the reopened schedule',
];

const makeStudent = (id, name, extra = {}) => ({
  _id: id,
  studentId: `64-${id}`,
  user: { fullName: name, email: `${id}@student.guc.edu.eg` },
  major: 'CS',
  currentSemester: 5,
  advisor: null,
  advisingReasons: [],
  workflowStatus: 'Not Started',
  blockingStep: null,
  lastUpdated: '2026-10-08T09:05:00',
  ...extra,
});

const ziad = makeStudent('1001', 'Ziad Emad', { blockingStep: 'Approval pending' });
const sara = makeStudent('1002', 'Sara Ali', { major: 'DMET', blockingStep: 'Approval pending' });
const omar = makeStudent('1003', 'Omar Adel');
const all = [ziad, sara, omar];

const advisorUser = { id: 'adv1', role: 'advisor', fullName: 'Dr. Advisor' };

function LocationDisplay() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}
const currentUrl = () => screen.getByTestId('location').textContent;

async function renderPage(entry = '/advising-students') {
  render(
    <AuthContext.Provider value={{ user: advisorUser, loading: false, logout: vi.fn() }}>
      <MemoryRouter initialEntries={[entry]}>
        <AdvisingStudentsPage />
        <LocationDisplay />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

// The search box waits before it updates the list, so allow more than waitFor's default.
const eventually = (assertion) => waitFor(assertion, { timeout: 4000 });
const lastFilterArg = () => filterAdvisingStudents.mock.calls.at(-1)?.[0];

async function choose(label, optionName) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByRole('option', { name: optionName }));
}

beforeEach(() => {
  vi.clearAllMocks();
  getAdvisingStudents.mockResolvedValue(all);
  searchAdvisingStudents.mockResolvedValue(all);
  filterAdvisingStudents.mockResolvedValue([ziad, sara]);
});

describe('Advising students page: pending request type (blocking step) filter', () => {
  it('is enabled and lists All, No blocking step and the nine steps (no swap step)', async () => {
    await renderPage();
    await screen.findByText('Omar Adel');

    const control = screen.getByRole('combobox', { name: LABEL });
    expect(control.getAttribute('aria-disabled')).not.toBe('true');

    fireEvent.mouseDown(control);
    const listbox = await screen.findByRole('listbox');
    const options = within(listbox)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['All', 'No blocking step', ...STEPS]);
    expect(options).not.toContain('Swap request awaiting review');
  });

  it('choosing a step filters by it, shows the returned rows and shows Clear filters', async () => {
    await renderPage();
    await screen.findByText('Omar Adel');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();

    await choose(LABEL, 'Approval pending');

    await eventually(() => expect(lastFilterArg()).toEqual({ blockingStep: 'Approval pending' }));
    await screen.findByText('Sara Ali');
    expect(screen.queryByText('Omar Adel')).toBeNull();
    expect(screen.getByText('Ziad Emad')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy();
  });

  it("choosing 'No blocking step' sends blockingStep: 'none'", async () => {
    filterAdvisingStudents.mockResolvedValue([omar]);
    await renderPage();
    await screen.findByText('Ziad Emad');

    await choose(LABEL, 'No blocking step');

    await eventually(() => expect(lastFilterArg()).toEqual({ blockingStep: 'none' }));
    await waitFor(() => expect(screen.queryByText('Ziad Emad')).toBeNull());
    const row = screen.getByText('Omar Adel').closest('tr');
    // Column 5 (index 4) is "Workflow status" with the blocking step under it; no blocking step means no second line.
    const workflowCell = within(row).getAllByRole('cell')[4];
    expect(workflowCell.querySelectorAll('p')).toHaveLength(0);
  });

  it('shows the blocking step of each row in the table', async () => {
    await renderPage();
    const row = (await screen.findByText('Ziad Emad')).closest('tr');
    expect(within(row).getByText('Approval pending')).toBeTruthy();
  });

  it('combined with another filter, the request contains both', async () => {
    await renderPage();
    await screen.findByText('Omar Adel');

    fireEvent.click(screen.getByRole('button', { name: /^More filters/ })); // Major is in the Filters panel (UI revamp)
    await choose('Major', 'CS');
    await eventually(() => expect(lastFilterArg()).toEqual({ major: 'CS' }));
    await choose(LABEL, 'Approval pending');

    await eventually(() =>
      expect(lastFilterArg()).toEqual({ major: 'CS', blockingStep: 'Approval pending' }),
    );
  });

  it('combined with a search term, only the students matching both are shown', async () => {
    searchAdvisingStudents.mockResolvedValue([sara, omar]);
    filterAdvisingStudents.mockResolvedValue([ziad, sara]);
    await renderPage('/advising-students?search=a&blockingStep=Approval%20pending');

    await screen.findByText('Sara Ali');
    expect(searchAdvisingStudents).toHaveBeenCalledWith('a');
    expect(filterAdvisingStudents).toHaveBeenCalledWith({ blockingStep: 'Approval pending' });
    expect(screen.queryByText('Ziad Emad')).toBeNull();
    expect(screen.queryByText('Omar Adel')).toBeNull();
  });

  it('a page opened with ?blockingStep=Approval%20pending starts filtered and shows the value', async () => {
    await renderPage('/advising-students?blockingStep=Approval%20pending');

    await screen.findByText('Sara Ali');
    expect(filterAdvisingStudents).toHaveBeenCalledWith({ blockingStep: 'Approval pending' });
    expect(screen.getByRole('combobox', { name: LABEL }).textContent).toContain('Approval pending');
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy();
  });

  it('writes the choice to the URL and Clear filters removes it and loads the full list', async () => {
    await renderPage('/advising-students?blockingStep=Approval%20pending');
    await screen.findByText('Sara Ali');
    expect(new URLSearchParams(currentUrl().split('?')[1]).get('blockingStep')).toBe(
      'Approval pending',
    );
    getAdvisingStudents.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    await screen.findByText('Omar Adel');
    expect(currentUrl()).toBe('/advising-students');
    expect(getAdvisingStudents).toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: LABEL }).textContent).not.toContain(
      'Approval pending',
    );
  });

  it('shows a server error in the error area', async () => {
    filterAdvisingStudents.mockRejectedValue({
      response: { data: { message: 'Invalid blocking step' } },
    });
    await renderPage('/advising-students?blockingStep=Approval%20pending');

    expect(await screen.findByText('Invalid blocking step')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

