import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App';
import StudentsPage from '../src/pages/students/StudentsPage';
import { AuthContext } from '../src/context/AuthContext';
import { getStudents } from '../src/api/students';
import http from '../src/api/http';
import navItems from '../src/layouts/navItems';

vi.mock('../src/api/http', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  // Surface the backend envelope through the shared helper boundary.
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const mona = { _id: 'a1', fullName: 'Mona Sherif', email: 'mona@guc.edu.eg' };
const omar = { _id: 'a2', fullName: 'Omar Adel', email: 'omar@guc.edu.eg' };
// One advising student with every value, one normal student with the optional values missing.
const ziad = {
  _id: 's1',
  studentId: '64-10010',
  fullName: 'Ziad Emad',
  email: 'ziad.emad@student.guc.edu.eg',
  studentType: 'advising_student',
  major: 'DMET',
  currentSemester: 6,
  academicStanding: 'Probation',
  advisor: mona,
  workflowStatus: 'Not Started',
  blockingStep: 'Approval pending',
  isActive: true,
  lastUpdated: '2026-10-08T09:05:00',
};
const sara = {
  _id: 's2',
  studentId: '64-10011',
  fullName: 'Sara Ali',
  email: 'sara.ali@student.guc.edu.eg',
  studentType: 'normal_student',
  major: null,
  currentSemester: 2,
  academicStanding: 'Good Academic Standing',
  advisor: null,
  workflowStatus: 'Schedule Assigned',
  blockingStep: null,
  isActive: false,
  lastUpdated: '2026-01-15T17:40:00',
};
// The advisor-options call returns a duplicate advisor that must appear only once.
const advisorRows = [
  ziad,
  { ...ziad, _id: 's3', advisor: omar },
  { ...ziad, _id: 's4', advisor: mona },
];

const isAdvisorOptionsCall = (config) =>
  config?.params?.studentType === 'advising_student' && config?.params?.limit === 100;

// Answer every GET the app can make; the main list can be swapped per test.
function mockApi({
  rows = [ziad, sara],
  meta = { page: 1, limit: 20, total: 33, pages: 1 },
  error,
} = {}) {
  http.get.mockImplementation((url, config) => {
    if (url === '/students') {
      if (isAdvisorOptionsCall(config))
        return Promise.resolve({
          data: { data: advisorRows, meta: { page: 1, limit: 100, total: 3, pages: 1 } },
        });
      if (error) return Promise.reject(error);
      return Promise.resolve({ data: { data: rows, meta } });
    }
    if (url === '/notifications/unread-count')
      return Promise.resolve({ data: { data: { count: 0 } } });
    if (url === '/health')
      return Promise.resolve({ data: { data: { status: 'ok', db: 'connected' } } });
    return Promise.resolve({
      data: { data: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } },
    });
  });
}

// Params of every list request (excluding the advisor-options request).
const listCalls = () =>
  http.get.mock.calls
    .filter(([url, config]) => url === '/students' && !isAdvisorOptionsCall(config))
    .map(([, config]) => config.params);
const lastListParams = () => listCalls().at(-1);
// Compare keys exactly and values as text, so a select may hold 3 or '3'.
const normalize = (params) =>
  Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)]));
async function expectLastParams(expected) {
  await waitFor(() => expect(normalize(lastListParams() ?? {})).toEqual(normalize(expected)));
}

// Picks one option from a MUI select: opens it by its label, then clicks the option.
async function choose(label, optionName) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByRole('option', { name: optionName }));
}

async function renderPage() {
  render(
    <MemoryRouter>
      <StudentsPage />
    </MemoryRouter>,
  );
  await screen.findByText('Ziad Emad');
}

// Moves to page 2 first, so a filter change proves it goes back to page 1.
async function goToPage2() {
  fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }));
  await expectLastParams({ page: 2, limit: 20 });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockApi();
});

describe('getStudents API wrapper', () => {
  it('sends only the non-empty params to GET /students and returns { items, meta }', async () => {
    const meta = { page: 1, limit: 20, total: 33, pages: 2 };
    http.get.mockResolvedValueOnce({ data: { data: [ziad], meta } });
    const result = await getStudents({
      page: 1,
      limit: 20,
      q: '',
      studentType: undefined,
      advisor: null,
      major: 'CS',
      currentSemester: 3,
      academicStanding: '',
      workflowStatus: undefined,
      blockingStep: null,
      accountStatus: 'active',
    });
    expect(http.get).toHaveBeenCalledWith('/students', {
      params: { page: 1, limit: 20, major: 'CS', currentSemester: 3, accountStatus: 'active' },
    });
    expect(result).toEqual({ items: [ziad], meta });
  });
});

describe('Students page (REQ-006 list)', () => {
  it('shows the heading, the 12 column headers and the total', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Students' })).toBeTruthy();
    for (const header of [
      'Student ID',
      'Full name',
      'GUC email',
      'Type',
      'Major',
      'Semester',
      'Academic standing',
      'Advisor',
      'Workflow status',
      'Blocking step',
      'Account',
      'Last updated',
    ])
      expect(screen.getByRole('columnheader', { name: header })).toBeTruthy();
    expect(screen.getAllByRole('columnheader')).toHaveLength(12);
    // REQ-008 change: Academic standing comes right after Semester.
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers.indexOf('Academic standing')).toBe(headers.indexOf('Semester') + 1);
    expect(screen.getByText('33 students')).toBeTruthy();
  });

  it('first asks for page 1 with 20 rows and no filters', async () => {
    await renderPage();
    expect(normalize(listCalls()[0])).toEqual(normalize({ page: 1, limit: 20 }));
  });

  it('shows every value of a full row', async () => {
    await renderPage();
    const row = screen.getByText('Ziad Emad').closest('tr');
    for (const text of [
      '64-10010',
      'ziad.emad@student.guc.edu.eg',
      'Advising student',
      'DMET',
      '6',
      'Probation',
      'Mona Sherif',
      'Not Started',
      'Approval pending',
      'Active',
      '2026-10-08 09:05',
    ])
      expect(within(row).getByText(text)).toBeTruthy();
  });

  it('shows — for a missing major, advisor and blocking step, Student type label and Inactive', async () => {
    await renderPage();
    const row = screen.getByText('Sara Ali').closest('tr');
    expect(within(row).getByText('Student')).toBeTruthy();
    expect(within(row).getByText('Good Academic Standing')).toBeTruthy();
    expect(within(row).getAllByText('—')).toHaveLength(3);
    expect(within(row).getByText('Inactive')).toBeTruthy();
    expect(within(row).getByText('Schedule Assigned')).toBeTruthy();
    expect(within(row).getByText('2026-01-15 17:40')).toBeTruthy();
  });

  it('shows "No students match your search." for an empty list', async () => {
    mockApi({ rows: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
    render(
      <MemoryRouter>
        <StudentsPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText('No students match your search.')).toBeTruthy();
  });

  it('shows the server error message in an alert', async () => {
    mockApi({ error: { response: { data: { message: 'Boom' } } } });
    render(
      <MemoryRouter>
        <StudentsPage />
      </MemoryRouter>,
    );
    const alert = await screen.findByText('Boom');
    expect(alert.closest('[role="alert"]')).toBeTruthy();
  });

  it('asks for page 2 when page 2 is clicked', async () => {
    mockApi({ meta: { page: 1, limit: 20, total: 33, pages: 2 } });
    await renderPage();
    await goToPage2();
  });
});

describe('Students page search and filters (REQ-007 / REQ-008)', () => {
  beforeEach(() => mockApi({ meta: { page: 1, limit: 20, total: 33, pages: 2 } }));

  it('Search sends the trimmed q and goes back to page 1', async () => {
    await renderPage();
    await goToPage2();
    fireEvent.change(screen.getByLabelText('Search by student ID, name or email'), {
      target: { value: '  ahmed  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await expectLastParams({ page: 1, limit: 20, q: 'ahmed' });
  });

  it('has no Blocking step text field and Search sends only q', async () => {
    await renderPage();
    expect(screen.queryByRole('textbox', { name: 'Blocking step' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Blocking step' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search by student ID, name or email'), {
      target: { value: 'ahmed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await expectLastParams({ page: 1, limit: 20, q: 'ahmed' });
  });

  it('the Blocking step select comes right after Workflow status', async () => {
    await renderPage();
    const workflow = screen.getByRole('combobox', { name: 'Workflow status' });
    const blocking = screen.getByRole('combobox', { name: 'Blocking step' });
    const boxes = screen.getAllByRole('combobox');
    expect(boxes.indexOf(blocking)).toBe(boxes.indexOf(workflow) + 1);
  });

  it('the Blocking step select lists All, None and the 10 steps in order', async () => {
    await renderPage();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Blocking step' }));
    const listbox = await screen.findByRole('listbox');
    const options = within(listbox)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual([
      'All',
      'None',
      'Swap request awaiting review',
      'Advisor to create the draft',
      'Advisor to complete the draft',
      'Student review or slot-change request',
      'Slot-change request decision',
      'Approval pending',
      'Student payment choice',
      'Awaiting settlement (next installment)',
      'Advisor to process the schedule',
      'Advisor to update the reopened schedule',
    ]);
  });

  it.each([
    ['Student type', 'Advising student', 'studentType', 'advising_student'],
    ['Major', 'DMET', 'major', 'DMET'],
    ['Semester', '3', 'currentSemester', '3'],
    ['Academic standing', 'Probation', 'academicStanding', 'Probation'],
    ['Workflow status', 'Pending Approval', 'workflowStatus', 'Pending Approval'],
    ['Blocking step', 'None', 'blockingStep', 'none'],
    ['Blocking step', 'Advisor to create the draft', 'blockingStep', 'Advisor to create the draft'],
    ['Account status', 'Inactive', 'accountStatus', 'inactive'],
  ])(
    'the %s select sends its value and goes back to page 1',
    async (label, option, param, value) => {
      await renderPage();
      await goToPage2();
      await choose(label, option);
      await expectLastParams({ page: 1, limit: 20, [param]: value });
    },
  );

  it('the Advisor select lists each distinct advisor once and sends the advisor _id', async () => {
    await renderPage();
    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith('/students', {
        params: expect.objectContaining({ studentType: 'advising_student', limit: 100 }),
      }),
    );
    await goToPage2();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Advisor' }));
    const listbox = await screen.findByRole('listbox');
    await within(listbox).findByRole('option', { name: 'Omar Adel' });
    expect(within(listbox).getAllByRole('option', { name: 'Mona Sherif' })).toHaveLength(1);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Omar Adel' }));
    await expectLastParams({ page: 1, limit: 20, advisor: 'a2' });
  });

  it('Clear filters empties the search, the blocking step and the other selects', async () => {
    await renderPage();
    fireEvent.change(screen.getByLabelText('Search by student ID, name or email'), {
      target: { value: 'ahmed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await choose('Blocking step', 'Student payment choice');
    await choose('Major', 'CS');
    await expectLastParams({
      page: 1,
      limit: 20,
      q: 'ahmed',
      blockingStep: 'Student payment choice',
      major: 'CS',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await expectLastParams({ page: 1, limit: 20 });
    expect(screen.getByLabelText('Search by student ID, name or email').value).toBe('');
    expect(screen.getByRole('combobox', { name: 'Blocking step' }).textContent).not.toContain(
      'Student payment choice',
    );
  });
});

describe('Students navigation and route guard', () => {
  it.each([
    ['coordinator', true],
    ['administrator', true],
    ['advisor', false],
    ['normal_student', false],
    ['advising_student', false],
  ])('sidebar link for %s visible: %s', (role, visible) => {
    const item = navItems.find((entry) => entry.path === '/students');
    expect(item).toMatchObject({ label: 'Students', path: '/students' });
    expect(item.roles.includes(role)).toBe(visible);
  });

  it.each([
    ['coordinator', true],
    ['administrator', true],
    ['normal_student', false],
  ])('the /students route for %s shows the page: %s', async (role, allowed) => {
    render(
      <AuthContext.Provider
        value={{ user: { role, fullName: 'Test User' }, loading: false, logout: vi.fn() }}
      >
        <MemoryRouter initialEntries={['/students']}>
          <App />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    if (allowed) {
      expect(await screen.findByRole('heading', { level: 1, name: 'Students' })).toBeTruthy();
      expect(screen.getAllByRole('link', { name: 'Students' }).length).toBeGreaterThan(0);
    } else {
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Welcome, Test User' }),
      ).toBeTruthy();
      expect(screen.queryByRole('heading', { level: 1, name: 'Students' })).toBeNull();
      expect(screen.queryAllByRole('link', { name: 'Students' })).toHaveLength(0);
    }
  });
});
