import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AxiosError } from 'axios';
import ScheduleAssignmentsPage from '../src/pages/scheduleAssignments/ScheduleAssignmentsPage';
import ScheduleTemplatesPage from '../src/pages/scheduleTemplates/ScheduleTemplatesPage';
import CreateScheduleTemplatePage from '../src/pages/scheduleTemplates/CreateScheduleTemplatePage';
import EditScheduleTemplatePage from '../src/pages/scheduleTemplates/EditScheduleTemplatePage';
import ScheduleTemplateEditor from '../src/components/ScheduleTemplateEditor';
import { NotifyProvider, PageContainer } from '../src/ui';
import {
  assignStudent,
  autoAssign,
  getAssignmentTerms,
  getCohort,
} from '../src/api/scheduleAssignments';
import {
  getScheduleTemplate,
  getScheduleTemplates,
  getTemplateOptions,
  getTemplateTerms,
  updateScheduleTemplate,
} from '../src/api/scheduleTemplates';

// Pages load in two steps (terms, then the cohort or options), which can take longer than the default 1 s when
// several test files run in parallel on a slow machine.
configure({ asyncUtilTimeout: 5000 });

// Frontend revamp of the Coordinator's REQ-028 to REQ-030 pages: the UI kit structure (header, numbered sections,
// DataTable, StatCard, ConfirmDialog, notify) and their behaviour. The server rules are tested in server/tests.

vi.mock('../src/api/scheduleAssignments', () => ({
  getAssignmentTerms: vi.fn(),
  getCohort: vi.fn(),
  autoAssign: vi.fn(),
  assignStudent: vi.fn(),
}));

vi.mock('../src/api/scheduleTemplates', () => ({
  getTemplateTerms: vi.fn(),
  getTemplateOptions: vi.fn(),
  getScheduleTemplates: vi.fn(),
  createScheduleTemplate: vi.fn(),
  getScheduleTemplate: vi.fn(),
  updateScheduleTemplate: vi.fn(),
}));

const TERM = { _id: 't1', academicYear: '2026/2027', season: 'Winter' };
const COHORT = {
  groups: [
    { templateId: 'g1', groupNumber: 1, studentCount: 1, seatsLeft: 22 },
    { templateId: 'g2', groupNumber: 2, studentCount: 0, seatsLeft: 0 },
  ],
  students: [
    {
      _id: 's1',
      studentId: '58-10001',
      fullName: 'Khalid Khedr',
      email: 'khalid.khedr@student.guc.edu.eg',
      assigned: true,
      groupNumber: 1,
    },
    {
      _id: 's2',
      studentId: '58-10002',
      fullName: 'Nour Hossam',
      email: 'nour.hossam@student.guc.edu.eg',
      assigned: false,
      groupNumber: null,
    },
  ],
};

// Renders a page inside the router and the notification provider, at the given address.
function renderAt(element, url, path) {
  return render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path={path} element={element} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );
}

// Opens an MUI select and clicks one of its options.
async function choose(combobox, optionName) {
  fireEvent.mouseDown(combobox);
  const listbox = await screen.findByRole('listbox');
  fireEvent.click(within(listbox).getByRole('option', { name: optionName }));
}

beforeEach(() => {
  vi.resetAllMocks();
  getAssignmentTerms.mockResolvedValue([TERM]);
  getCohort.mockResolvedValue(COHORT);
  getTemplateTerms.mockResolvedValue([TERM]);
});

describe('Assign students (REQ-030)', () => {
  const renderAssign = (query = '') =>
    renderAt(<ScheduleAssignmentsPage />, `/schedule-assignments${query}`, '/schedule-assignments');

  it('asks for a major and semester first, in an empty state', async () => {
    renderAssign();
    expect(await screen.findByRole('heading', { name: 'Assign students' })).toBeTruthy();
    expect(await screen.findByText('Choose a major and a semester')).toBeTruthy();
    expect(getCohort).not.toHaveBeenCalled();
  });

  it('reads the cohort from the URL and shows the groups as tiles and the students in the table', async () => {
    renderAssign('?major=CS&semester=7');
    expect(await screen.findByText('Khalid Khedr')).toBeTruthy();
    expect(getCohort).toHaveBeenCalledWith({ term: 't1', major: 'CS', semester: 7 });
    expect(screen.getByText('Published groups')).toBeTruthy();
    expect(screen.getByText('Seats left: 22')).toBeTruthy();
    expect(screen.getByText('No seats left')).toBeTruthy();
    expect(screen.getByText('Not assigned')).toBeTruthy();
    expect(screen.getByRole('table')).toBeTruthy();
  });

  it('confirms a move before reassigning, then announces it', async () => {
    assignStudent.mockResolvedValue({
      student: { fullName: 'Khalid Khedr' },
      previousGroupNumber: 1,
      groupNumber: 2,
    });
    renderAssign('?major=CS&semester=7');
    await screen.findByText('Khalid Khedr');
    const [khalidGroup] = screen.getAllByRole('combobox', { name: /New group for/ });
    await choose(khalidGroup, /Group 2/);
    fireEvent.click(screen.getByRole('button', { name: 'Reassign Khalid Khedr' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/moves from group 1 to group 2/)).toBeTruthy();
    expect(assignStudent).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move student' }));

    await waitFor(() =>
      expect(assignStudent).toHaveBeenCalledWith('s1', { term: 't1', groupNumber: 2 }),
    );
    expect(await screen.findByText('Khalid Khedr moved from group 1 to group 2.')).toBeTruthy();
  });

  it('confirms auto-assign and announces the result', async () => {
    autoAssign.mockResolvedValue({
      assigned: [{ student: { _id: 's2' }, groupNumber: 1 }],
      failed: [],
    });
    renderAssign('?major=CS&semester=7');
    await screen.findByText('Nour Hossam');
    fireEvent.click(screen.getByRole('button', { name: 'Auto-assign unassigned (1)' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Auto-assign' }));
    await waitFor(() =>
      expect(autoAssign).toHaveBeenCalledWith({ term: 't1', major: 'CS', semester: 7 }),
    );
    expect(await screen.findByText('Assigned 1 student (group 1: 1).')).toBeTruthy();
  });

  it('searches the students by name, student ID or email, and filters by group', async () => {
    renderAssign('?major=CS&semester=7');
    await screen.findByText('Khalid Khedr');
    const search = () =>
      screen.getByRole('textbox', { name: 'Search by name, student ID or email' });
    fireEvent.change(search(), { target: { value: 'nour' } });
    await waitFor(() => expect(screen.queryByText('Khalid Khedr')).toBeNull());
    expect(screen.getByText('Nour Hossam')).toBeTruthy();

    fireEvent.change(search(), { target: { value: '58-10001' } });
    expect(await screen.findByText('Khalid Khedr')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Nour Hossam')).toBeNull());

    fireEvent.change(search(), { target: { value: 'nobody' } });
    expect(await screen.findByText('No students match')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Khalid Khedr')).toBeTruthy();

    await choose(screen.getByRole('combobox', { name: 'Current group' }), 'Not assigned');
    await waitFor(() => expect(screen.queryByText('Khalid Khedr')).toBeNull());
    expect(screen.getByText('Nour Hossam')).toBeTruthy();
  });

  it('shows plain words and a retry when the students cannot be loaded', async () => {
    getCohort.mockRejectedValueOnce(
      new AxiosError('failed', 'ERR', undefined, undefined, {
        status: 500,
        data: { message: 'Could not load the cohort' },
      }),
    );
    renderAssign('?major=CS&semester=7');
    expect(await screen.findByText('Could not load the students')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Khalid Khedr')).toBeTruthy();
  });
});

describe('Schedule templates list (REQ-028, REQ-029)', () => {
  const renderList = (query = '') =>
    renderAt(<ScheduleTemplatesPage />, `/schedule-templates${query}`, '/schedule-templates');

  it('lists the templates of the term with a status chip and an edit link', async () => {
    getScheduleTemplates.mockResolvedValue([
      {
        _id: 'tpl1',
        major: 'CS',
        semester: 7,
        groupNumber: 1,
        status: 'published',
        courseCount: 5,
        createdBy: 'Karim Lotfy',
        updatedAt: '2026-11-06T12:00:00.000Z',
        inUse: true,
      },
    ]);
    renderList('?term=t1');
    expect(await screen.findByRole('heading', { name: 'Schedule templates' })).toBeTruthy();
    expect(await screen.findByText('Published')).toBeTruthy();
    expect(getScheduleTemplates).toHaveBeenCalledWith({ term: 't1' });
    expect(screen.getByText('Assigned to students')).toBeTruthy();
    const view = screen.getByRole('link', { name: /View CS semester 7 group 1/ });
    expect(view.getAttribute('href')).toBe('/schedule-templates/tpl1/edit');
  });

  it('shows an empty state that offers to create the first template', async () => {
    getScheduleTemplates.mockResolvedValue([]);
    renderList();
    expect(await screen.findByText('No templates for this term yet')).toBeTruthy();
    const links = screen.getAllByRole('link', { name: 'Create template' });
    expect(links.every((l) => l.getAttribute('href') === '/schedule-templates/new?term=t1')).toBe(
      true,
    );
  });
});

describe('Create schedule template (REQ-028)', () => {
  it('takes the term from the URL and asks for the group first', async () => {
    renderAt(
      <CreateScheduleTemplatePage />,
      '/schedule-templates/new?term=t1',
      '/schedule-templates/new',
    );
    expect(await screen.findByRole('heading', { name: 'Create schedule template' })).toBeTruthy();
    expect(await screen.findByText('Choose the group first')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Term' }).textContent).toContain(
      '2026/2027 Winter',
    );
  });
});

describe('Template editor (REQ-028, REQ-029)', () => {
  const OPTIONS = [
    {
      offeringId: 'o1',
      courseCode: 'CSEN 701',
      courseName: 'Embedded Systems',
      hours: { lecture: 2, tutorial: 0, lab: 0 },
      plan: {
        lecture: { weekly: 1, alternating: 0 },
        tutorial: { weekly: 0, alternating: 0 },
        lab: { weekly: 0, alternating: 0 },
      },
      slots: [
        {
          _id: 'sl1',
          type: 'lecture',
          groupNumber: 1,
          day: 'Saturday',
          startTime: '08:15',
          endTime: '09:45',
          room: 'H13',
          remainingCapacity: 25,
        },
      ],
    },
  ];

  // Renders the editor the way the pages do, inside a PageContainer.
  const renderEditor = (props) =>
    render(
      <NotifyProvider>
        <MemoryRouter>
          <PageContainer>
            <ScheduleTemplateEditor options={OPTIONS} groupNumber={1} cancelTo="/x" {...props} />
          </PageContainer>
        </MemoryRouter>
      </NotifyProvider>,
    );

  it('lists slots as rows without a table, and publishes once every course is covered', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderEditor({ onSave });
    expect(screen.getByText('Courses and slots')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    const publish = screen.getByRole('button', { name: 'Publish' });
    expect(publish.disabled).toBe(true);

    await choose(
      screen.getByRole('combobox', { name: /Use as Lecture: Saturday 08:15-09:45/ }),
      'Weekly',
    );
    expect(await screen.findByText(/Ready to publish/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(true, expect.any(Array)));
  });

  it("shows the server's reason when saving fails", async () => {
    const onSave = vi.fn().mockRejectedValue(
      new AxiosError('failed', 'ERR', undefined, undefined, {
        status: 400,
        data: { message: 'A slot is full', details: [{ path: 'courses', message: 'H13 is full' }] },
      }),
    );
    renderEditor({ onSave });
    await choose(
      screen.getByRole('combobox', { name: /Use as Lecture: Saturday 08:15-09:45/ }),
      'Weekly',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    expect(await screen.findByText('Could not save the template')).toBeTruthy();
    expect(screen.getByText('H13 is full')).toBeTruthy();
  });

  it('is read-only with no save buttons when the template is assigned to students', () => {
    renderEditor({ onSave: vi.fn(), readOnly: true });
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.getByText('Weekly preview')).toBeTruthy();
  });
});

describe('Edit schedule template (REQ-029)', () => {
  const OPTIONS = [
    {
      offeringId: 'o1',
      courseCode: 'CSEN 701',
      courseName: 'Embedded Systems',
      hours: { lecture: 2, tutorial: 0, lab: 0 },
      plan: {
        lecture: { weekly: 1, alternating: 0 },
        tutorial: { weekly: 0, alternating: 0 },
        lab: { weekly: 0, alternating: 0 },
      },
      slots: [
        {
          _id: 'sl1',
          type: 'lecture',
          groupNumber: 1,
          day: 'Saturday',
          startTime: '08:15',
          endTime: '09:45',
          room: 'H13',
          remainingCapacity: 25,
        },
      ],
    },
  ];
  const TEMPLATE = {
    _id: 'tpl1',
    term: TERM,
    major: 'CS',
    semester: 7,
    groupNumber: 1,
    status: 'draft',
    inUse: false,
    courses: [{ offering: 'o1', slots: [{ slotId: 'sl1', week: null }] }],
  };

  // Renders the edit page with a list route, so saving can return to it.
  const renderEdit = () =>
    render(
      <NotifyProvider>
        <MemoryRouter initialEntries={['/schedule-templates/tpl1/edit']}>
          <Routes>
            <Route path="/schedule-templates/:id/edit" element={<EditScheduleTemplatePage />} />
            <Route path="/schedule-templates" element={<p>Templates list</p>} />
          </Routes>
        </MemoryRouter>
      </NotifyProvider>,
    );

  beforeEach(() => {
    getTemplateOptions.mockResolvedValue(OPTIONS);
  });

  it('shows a template assigned to students read-only', async () => {
    getScheduleTemplate.mockResolvedValue({ ...TEMPLATE, status: 'published', inUse: true });
    renderEdit();
    expect(await screen.findByRole('heading', { name: 'View schedule template' })).toBeTruthy();
    expect(await screen.findByText(/can no longer be edited/)).toBeTruthy();
    expect(screen.getAllByText('Assigned to students').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Publish/ })).toBeNull();
  });

  it('saves, announces it and returns to the list of the same term', async () => {
    getScheduleTemplate.mockResolvedValue(TEMPLATE);
    updateScheduleTemplate.mockResolvedValue({});
    renderEdit();
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() =>
      expect(updateScheduleTemplate).toHaveBeenCalledWith('tpl1', {
        courses: expect.any(Array),
        publish: true,
      }),
    );
    expect(await screen.findByText('Template for CS semester 7 group 1 published.')).toBeTruthy();
    expect(await screen.findByText('Templates list')).toBeTruthy();
  });

  it('locks the page when students were assigned while editing', async () => {
    getScheduleTemplate.mockResolvedValue(TEMPLATE);
    updateScheduleTemplate.mockRejectedValue(
      new AxiosError('failed', 'ERR', undefined, undefined, {
        status: 409,
        data: { message: 'This template is already assigned to students.' },
      }),
    );
    renderEdit();
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('heading', { name: 'View schedule template' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('offers a reload when another Coordinator saved first', async () => {
    getScheduleTemplate.mockResolvedValue(TEMPLATE);
    updateScheduleTemplate.mockRejectedValue(
      new AxiosError('failed', 'ERR', undefined, undefined, {
        status: 409,
        data: { message: 'Someone else saved this template first.' },
      }),
    );
    renderEdit();
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/Reloading shows the latest saved version/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(getScheduleTemplate).toHaveBeenCalledTimes(2));
  });
});
