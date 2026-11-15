import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import CoursesPage from '../src/pages/courses/CoursesPage';
import CourseFormDialog from '../src/pages/courses/CourseFormDialog';
import CourseDetailsDialog from '../src/pages/courses/CourseDetailsDialog';
import CourseDeleteDialog from '../src/pages/courses/CourseDeleteDialog';
import {
  createCourse,
  deleteCourse,
  getAllCourses,
  getCourse,
  getCourses,
  updateCourse,
} from '../src/api/courses';

// The API module is mocked, so these tests exercise the real screens without a server.
vi.mock('../src/api/courses', () => ({
  getCourses: vi.fn(),
  getCourse: vi.fn(),
  getAllCourses: vi.fn(),
  createCourse: vi.fn(),
  updateCourse: vi.fn(),
  deleteCourse: vi.fn(),
}));

const course = {
  _id: 'c1',
  code: 'CSEN 102',
  name: 'Introduction to Computer Science',
  creditHours: 6,
  lectureHours: 2,
  tutorialHours: 1,
  labHours: 3,
  type: 'core',
  majors: ['CSEN', 'DMET'],
  recommendedSemesters: [
    { major: 'CSEN', semester: 1 },
    { major: 'DMET', semester: 2 },
  ],
  offeringSeasons: ['Winter', 'Spring'],
  prerequisites: ['MATH 101'],
  createdAt: '2026-01-01T10:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
};
const second = {
  ...course,
  _id: 'c2',
  code: 'CSEN 202',
  name: 'Introduction to Programming',
  prerequisites: [],
};

// The shape of an error that axios raises for a failed request.
const serverError = (status, message, details) =>
  Object.assign(new Error(message), {
    isAxiosError: true,
    response: { status, data: { success: false, message, details } },
  });

const page = (courses, total = courses.length, pages = 1) => ({
  courses,
  meta: { page: 1, limit: 10, total, pages },
});

// The page shows its messages ("Course deleted") through the notification provider and keeps its page number in the URL.
const renderPage = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <CoursesPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.resetAllMocks();
  getCourses.mockResolvedValue(page([course, second]));
  getCourse.mockResolvedValue(course);
  getAllCourses.mockResolvedValue([course, second, { ...course, _id: 'c3', code: 'MATH 101' }]);
});

// Picks one option from a MUI select: opens it by its label, then clicks the option.
async function choose(user, label, optionName) {
  await user.click(screen.getByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: optionName }));
}

// Fills every required field of the create form; majors and semesters are left to each test.
async function fillRequired(user, { code = 'CSEN 150' } = {}) {
  await user.type(screen.getByLabelText(/^Code/), code);
  await user.type(screen.getByLabelText(/^Name/), 'Test Course');
  await user.type(screen.getByLabelText(/^Credit hours/), '6');
  await user.type(screen.getByLabelText(/^Lecture hours/), '2');
  await user.type(screen.getByLabelText(/^Tutorial hours/), '1');
  await user.type(screen.getByLabelText(/^Lab hours/), '3');
  await choose(user, /^Type/, 'core');
  await choose(user, /^Offering seasons/, 'Winter');
  await user.keyboard('{Escape}');
}

async function selectMajors(user, ...majors) {
  await user.click(screen.getByRole('combobox', { name: /^Majors/ }));
  for (const major of majors) await user.click(await screen.findByRole('option', { name: major }));
  await user.keyboard('{Escape}');
}

describe('REQ-19 - course catalogue page', () => {
  it('1. lists the courses with code, name, type, credit hours, majors and seasons', async () => {
    renderPage();
    const row = (await screen.findByText('CSEN 102')).closest('tr');
    expect(within(row).getByText('Introduction to Computer Science')).toBeTruthy();
    expect(within(row).getByText('core')).toBeTruthy();
    expect(within(row).getByText('6')).toBeTruthy();
    expect(within(row).getByText('CSEN')).toBeTruthy();
    expect(within(row).getByText('Winter, Spring')).toBeTruthy();
    expect(screen.getByText('CSEN 202')).toBeTruthy();
  });

  it('2. asks the server for page 1 with 10 rows per page', async () => {
    renderPage();
    await screen.findByText('CSEN 102');
    expect(getCourses).toHaveBeenCalledWith({ page: 1, limit: 10 });
  });

  it('3. shows "No courses yet" when the catalogue is empty', async () => {
    getCourses.mockResolvedValue(page([]));
    renderPage();
    expect(await screen.findByText('No courses yet')).toBeTruthy();
  });

  it('4. shows the server error and loads again when Retry is clicked', async () => {
    getCourses.mockRejectedValueOnce(serverError(500, 'Database is down'));
    renderPage();
    expect(await screen.findByText('Database is down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('CSEN 102')).toBeTruthy();
    expect(getCourses).toHaveBeenCalledTimes(2);
  });

  it('5. asks for page 2 when the next-page button is clicked', async () => {
    getCourses.mockResolvedValue(page([course], 25, 3));
    renderPage();
    await screen.findByText('CSEN 102');
    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await waitFor(() => expect(getCourses).toHaveBeenLastCalledWith({ page: 2, limit: 10 }));
  });

  // The shared table has page buttons only (no "rows per page" choice), so the page size stays at 10.
  it('5b. keeps asking for 10 rows on every page and goes back one page when the last row of a page is deleted', async () => {
    getCourses.mockResolvedValue(page([course], 11, 2));
    deleteCourse.mockResolvedValue({ _id: 'c1', code: 'CSEN 102', name: course.name });
    renderPage();
    await screen.findByText('CSEN 102');
    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await waitFor(() => expect(getCourses).toHaveBeenLastCalledWith({ page: 2, limit: 10 }));
    await screen.findByText('CSEN 102');
    fireEvent.click(screen.getByRole('button', { name: 'Delete CSEN 102' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(getCourses).toHaveBeenLastCalledWith({ page: 1, limit: 10 }));
  });

  it('6. has an Add course button, a View, an Edit and a Delete button on every row', async () => {
    renderPage();
    await screen.findByText('CSEN 102');
    expect(screen.getByRole('button', { name: 'Add course' })).toBeTruthy();
    for (const action of ['View', 'Edit', 'Delete']) {
      expect(screen.getByRole('button', { name: `${action} CSEN 102` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `${action} CSEN 202` })).toBeTruthy();
    }
  });

  it('7. opens an empty create form from Add course', async () => {
    renderPage();
    await screen.findByText('CSEN 102');
    fireEvent.click(screen.getByRole('button', { name: 'Add course' }));
    expect(await screen.findByText('Add course', { selector: 'h2' })).toBeTruthy();
    expect(screen.getByLabelText(/^Code/).value).toBe('');
  });

  it('8. opens the details of a course from View', async () => {
    renderPage();
    await screen.findByText('CSEN 102');
    fireEvent.click(screen.getByRole('button', { name: 'View CSEN 102' }));
    expect(await screen.findByText('CSEN 102 - Introduction to Computer Science')).toBeTruthy();
    expect(getCourse).toHaveBeenCalledWith('c1');
  });

  it('9. opens the edit form with the course values from Edit', async () => {
    renderPage();
    await screen.findByText('CSEN 102');
    fireEvent.click(screen.getByRole('button', { name: 'Edit CSEN 102' }));
    await screen.findByText('Edit course');
    await waitFor(() => expect(screen.getByLabelText(/^Code/).value).toBe('CSEN 102'));
    expect(screen.getByLabelText(/^Name/).value).toBe('Introduction to Computer Science');
  });

  it('10. refreshes the list and shows a message after a course is deleted', async () => {
    deleteCourse.mockResolvedValue({ _id: 'c1', code: 'CSEN 102', name: course.name });
    renderPage();
    await screen.findByText('CSEN 102');
    fireEvent.click(screen.getByRole('button', { name: 'Delete CSEN 102' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Course deleted')).toBeTruthy();
    expect(deleteCourse).toHaveBeenCalledWith('c1');
    await waitFor(() => expect(getCourses).toHaveBeenCalledTimes(2));
  });
});

describe('REQ-19 - course details dialog', () => {
  it('11. shows every field of the course', async () => {
    render(
      <CourseDetailsDialog
        courseId="c1"
        onClose={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );
    await screen.findByText('CSEN 102 - Introduction to Computer Science');
    expect(screen.getByText('2 / 1 / 3')).toBeTruthy();
    expect(screen.getByText('CSEN: semester 1')).toBeTruthy();
    expect(screen.getByText('DMET: semester 2')).toBeTruthy();
    expect(screen.getByText('MATH 101')).toBeTruthy();
    expect(screen.getByText('Winter')).toBeTruthy();
    expect(screen.getByText('Spring')).toBeTruthy();
    expect(screen.getByText('Created')).toBeTruthy();
    expect(screen.getByText('Last updated')).toBeTruthy();
  });

  it('12. shows "None" when a course has no prerequisites', async () => {
    getCourse.mockResolvedValue({ ...course, prerequisites: [] });
    render(
      <CourseDetailsDialog
        courseId="c1"
        onClose={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );
    await screen.findByText('CSEN 102 - Introduction to Computer Science');
    expect(screen.getByText('None')).toBeTruthy();
  });

  it('13. shows an error when the course cannot be loaded', async () => {
    getCourse.mockRejectedValue(serverError(404, 'Course not found'));
    render(
      <CourseDetailsDialog
        courseId="c1"
        onClose={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );
    expect(await screen.findByText('Course not found')).toBeTruthy();
  });

  it('14. the Edit and Delete buttons hand over the course', async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <CourseDetailsDialog courseId="c1" onClose={() => {}} onEdit={onEdit} onDelete={onDelete} />,
    );
    await screen.findByText('CSEN 102 - Introduction to Computer Science');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onEdit).toHaveBeenCalledWith('c1');
    expect(onDelete).toHaveBeenCalledWith(course);
  });
});

describe('REQ-18 - create form', () => {
  const renderCreate = (props = {}) =>
    render(<CourseFormDialog courseId={null} onClose={() => {}} onSaved={() => {}} {...props} />);

  it('15. has an editable Code field with the format hint', async () => {
    renderCreate();
    const code = screen.getByLabelText(/^Code/);
    expect(code.disabled).toBe(false);
    expect(screen.getByText('Format: CSEN 102 (letters, one space, 3-4 digits)')).toBeTruthy();
  });

  it('16. blocks an empty form and shows what is missing without calling the server', async () => {
    const user = userEvent.setup();
    renderCreate();
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    expect(screen.getByText('Code is required')).toBeTruthy();
    expect(screen.getByText('Name is required')).toBeTruthy();
    expect(screen.getByText('Credit hours are required')).toBeTruthy();
    expect(screen.getByText('Type is required')).toBeTruthy();
    expect(screen.getByText('Select at least one major')).toBeTruthy();
    expect(screen.getByText('Select at least one season')).toBeTruthy();
    expect(createCourse).not.toHaveBeenCalled();
  });

  it('17. ignores letters, "-" and "e" typed in the hours fields', async () => {
    const user = userEvent.setup();
    renderCreate();
    const lecture = screen.getByLabelText(/^Lecture hours/);
    await user.type(lecture, 'ab-e');
    expect(lecture.value).toBe('');
    await user.type(lecture, '2.5');
    expect(lecture.value).toBe('2.5');
  });

  it('18. blocks saving when a selected major has no recommended semester', async () => {
    const user = userEvent.setup();
    renderCreate();
    await fillRequired(user);
    await selectMajors(user, 'CSEN', 'DMET');
    await choose(user, 'CSEN semester', '3');
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    expect(screen.getByText('Every selected major needs a recommended semester')).toBeTruthy();
    expect(createCourse).not.toHaveBeenCalled();
  });

  it('19. blocks saving when no semester is chosen at all', async () => {
    const user = userEvent.setup();
    renderCreate();
    await fillRequired(user);
    await selectMajors(user, 'CSEN');
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    expect(screen.getByText('At least one recommended semester is required')).toBeTruthy();
    expect(createCourse).not.toHaveBeenCalled();
  });

  it('20. shows one semester row per selected major and removes it when the major is deselected', async () => {
    const user = userEvent.setup();
    renderCreate();
    await selectMajors(user, 'CSEN', 'DMET');
    expect(screen.getByRole('combobox', { name: 'CSEN semester' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'DMET semester' })).toBeTruthy();
    await selectMajors(user, 'DMET');
    expect(screen.queryByRole('combobox', { name: 'DMET semester' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'CSEN semester' })).toBeTruthy();
  });

  it('21. sends the trimmed code, numbers and one semester per major, then reports "Course created"', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    createCourse.mockResolvedValue({ ...course, _id: 'new' });
    renderCreate({ onSaved });
    await fillRequired(user, { code: ' CSEN 150 ' });
    await selectMajors(user, 'CSEN');
    await choose(user, 'CSEN semester', '3');
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    await waitFor(() => expect(createCourse).toHaveBeenCalledTimes(1));
    expect(createCourse).toHaveBeenCalledWith({
      code: 'CSEN 150',
      name: 'Test Course',
      creditHours: 6,
      lectureHours: 2,
      tutorialHours: 1,
      labHours: 3,
      type: 'core',
      majors: ['CSEN'],
      recommendedSemesters: [{ major: 'CSEN', semester: 3 }],
      offeringSeasons: ['Winter'],
      prerequisites: [],
    });
    expect(onSaved).toHaveBeenCalledWith('Course created');
  });

  it('22. shows a duplicate code (409) under the Code field and keeps the typed values', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    createCourse.mockRejectedValue(serverError(409, 'A course with code CSEN 150 already exists'));
    renderCreate({ onSaved });
    await fillRequired(user);
    await selectMajors(user, 'CSEN');
    await choose(user, 'CSEN semester', '3');
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    expect(await screen.findByText('A course with code CSEN 150 already exists')).toBeTruthy();
    expect(screen.getByLabelText(/^Code/).value).toBe('CSEN 150');
    expect(screen.getByLabelText(/^Name/).value).toBe('Test Course');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('23. shows the server validation messages under their fields', async () => {
    const user = userEvent.setup();
    createCourse.mockRejectedValue(
      serverError(400, 'Validation failed', [
        { path: 'code', message: 'Course code must look like "CSEN 102"' },
        {
          path: 'recommendedSemesters.0.semester',
          message: 'semester must be less than or equal to 10',
        },
        { path: '', message: 'A course cannot be its own prerequisite' },
      ]),
    );
    renderCreate();
    await fillRequired(user);
    await selectMajors(user, 'CSEN');
    await choose(user, 'CSEN semester', '3');
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    expect(await screen.findByText('Course code must look like "CSEN 102"')).toBeTruthy();
    expect(screen.getByText('semester must be less than or equal to 10')).toBeTruthy();
    expect(screen.getByText('A course cannot be its own prerequisite')).toBeTruthy();
  });

  it('24. shows an alert, and Create says why it cannot save, when the prerequisite list cannot be loaded', async () => {
    const user = userEvent.setup();
    getAllCourses.mockRejectedValue(serverError(500, 'Database is down'));
    renderCreate();
    expect(await screen.findByText(/The prerequisite list could not be loaded/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    expect(
      await screen.findByText(/cannot be created until the prerequisites can be loaded/),
    ).toBeTruthy();
    expect(createCourse).not.toHaveBeenCalled();
  });

  it('25. offers every existing course code as a prerequisite', async () => {
    const user = userEvent.setup();
    renderCreate();
    await waitFor(() => expect(getAllCourses).toHaveBeenCalled());
    await user.click(screen.getByLabelText(/^Prerequisites/));
    expect(await screen.findByRole('option', { name: 'CSEN 102' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'CSEN 202' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'MATH 101' })).toBeTruthy();
  });

  it('49. blocks credit hours below 1 without calling the server', async () => {
    const user = userEvent.setup();
    renderCreate();
    await user.type(screen.getByLabelText(/^Credit hours/), '0');
    await user.click(screen.getByRole('button', { name: 'Create course' }));
    expect(screen.getByText('Credit hours must be at least 1')).toBeTruthy();
    expect(createCourse).not.toHaveBeenCalled();
  });
});

describe('REQ-20 - edit form', () => {
  const renderEdit = (props = {}) =>
    render(<CourseFormDialog courseId="c1" onClose={() => {}} onSaved={() => {}} {...props} />);

  async function loaded() {
    await waitFor(() => expect(screen.getByLabelText(/^Code/).value).toBe('CSEN 102'));
  }

  it('26. fills the form with the course and lets the administrator change the code', async () => {
    renderEdit();
    await loaded();
    expect(screen.getByLabelText(/^Code/).disabled).toBe(false);
    expect(screen.getByLabelText(/^Credit hours/).value).toBe('6');
    expect(screen.getByRole('combobox', { name: 'CSEN semester' }).textContent).toBe('1');
    expect(screen.getByRole('combobox', { name: 'DMET semester' }).textContent).toBe('2');
    expect(
      screen.getByText(
        'Changing the code also updates every course that lists it as a prerequisite.',
      ),
    ).toBeTruthy();
  });

  it('27. Save says there is nothing to save until something changes', async () => {
    const user = userEvent.setup();
    updateCourse.mockResolvedValue({ ...course, name: `${course.name} II` });
    renderEdit();
    await loaded();
    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(save.disabled).toBe(false);
    await user.click(save);
    expect(await screen.findByText(/no changes to save/)).toBeTruthy();
    expect(updateCourse).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/^Name/), ' II');
    await user.click(save);
    await waitFor(() => expect(updateCourse).toHaveBeenCalledTimes(1));
  });

  it('28. sends only the changed field', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    updateCourse.mockResolvedValue({ ...course, name: 'Renamed' });
    renderEdit({ onSaved });
    await loaded();
    const name = screen.getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, 'Renamed');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateCourse).toHaveBeenCalledWith('c1', { name: 'Renamed' }));
    expect(onSaved).toHaveBeenCalledWith('Course updated');
  });

  it('29. sends the new code, trimmed and unchanged in case, only when it was edited', async () => {
    const user = userEvent.setup();
    updateCourse.mockResolvedValue({ ...course, code: 'CHEMp 150' });
    renderEdit();
    await loaded();
    const code = screen.getByLabelText(/^Code/);
    await user.clear(code);
    await user.type(code, ' CHEMp 150 ');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateCourse).toHaveBeenCalledWith('c1', { code: 'CHEMp 150' }));
  });

  it('30. does not send the code, and Save says there is nothing to save, when the code is typed back unchanged', async () => {
    const user = userEvent.setup();
    renderEdit();
    await loaded();
    const code = screen.getByLabelText(/^Code/);
    await user.clear(code);
    await user.type(code, 'CSEN 102');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/no changes to save/)).toBeTruthy();
    expect(updateCourse).not.toHaveBeenCalled();
  });

  it('31. shows a duplicate new code (409) under the Code field and keeps the dialog open', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    updateCourse.mockRejectedValue(serverError(409, 'A course with code CSEN 202 already exists'));
    renderEdit({ onSaved });
    await loaded();
    const code = screen.getByLabelText(/^Code/);
    await user.clear(code);
    await user.type(code, 'CSEN 202');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('A course with code CSEN 202 already exists')).toBeTruthy();
    expect(screen.getByLabelText(/^Code/).value).toBe('CSEN 202');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('32. shows the server format error under the Code field', async () => {
    const user = userEvent.setup();
    updateCourse.mockRejectedValue(
      serverError(400, 'Validation failed', [
        { path: 'code', message: 'Course code must look like "CSEN 102"' },
      ]),
    );
    renderEdit();
    await loaded();
    const code = screen.getByLabelText(/^Code/);
    await user.clear(code);
    await user.type(code, 'csen9005');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Course code must look like "CSEN 102"')).toBeTruthy();
  });

  it('33. blocks saving when every semester is cleared', async () => {
    const user = userEvent.setup();
    renderEdit();
    await loaded();
    await choose(user, 'CSEN semester', 'None');
    await choose(user, 'DMET semester', 'None');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('At least one recommended semester is required')).toBeTruthy();
    expect(updateCourse).not.toHaveBeenCalled();
  });

  it('34. does not offer the course itself, or the code being typed, as a prerequisite', async () => {
    const user = userEvent.setup();
    renderEdit();
    await loaded();
    await user.click(screen.getByLabelText(/^Prerequisites/));
    expect(await screen.findByRole('option', { name: 'CSEN 202' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'CSEN 102' })).toBeNull();
    await user.keyboard('{Escape}');
    const code = screen.getByLabelText(/^Code/);
    await user.clear(code);
    await user.type(code, 'CSEN 202');
    await user.click(screen.getByLabelText(/^Prerequisites/));
    await waitFor(() => expect(screen.queryByRole('option', { name: 'CSEN 202' })).toBeNull());
  });

  it('35. shows an error when the course cannot be loaded, and Save says there is nothing to save', async () => {
    const user = userEvent.setup();
    getCourse.mockRejectedValue(serverError(404, 'Course not found'));
    renderEdit();
    expect(await screen.findByText('Course not found')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText(/could not be loaded, so there is nothing to save/),
    ).toBeTruthy();
    expect(updateCourse).not.toHaveBeenCalled();
  });
});

describe('REQ-21 - delete dialog', () => {
  const renderDelete = (props = {}) =>
    render(
      <CourseDeleteDialog
        open
        course={course}
        onClose={() => {}}
        onDeleted={() => {}}
        {...props}
      />,
    );

  it('36. asks for confirmation with the course code and name', () => {
    renderDelete();
    expect(screen.getByText(/Delete "CSEN 102 - Introduction to Computer Science"\?/)).toBeTruthy();
    expect(screen.getByText(/This cannot be undone/)).toBeTruthy();
    expect(screen.queryByText(/prerequisites of every course/)).toBeNull();
  });

  it('37. does nothing when Cancel is clicked', () => {
    const onClose = vi.fn();
    renderDelete({ onClose });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(deleteCourse).not.toHaveBeenCalled();
  });

  it('38. deletes the course and hands the result to the page', async () => {
    const onDeleted = vi.fn();
    const result = { _id: 'c1', code: 'CSEN 102', name: course.name };
    deleteCourse.mockResolvedValue(result);
    renderDelete({ onDeleted });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(result));
    expect(deleteCourse).toHaveBeenCalledWith('c1');
  });

  it('39. keeps the dialog open and shows the error when the delete fails', async () => {
    const onDeleted = vi.fn();
    deleteCourse.mockRejectedValue(serverError(404, 'Course not found'));
    renderDelete({ onDeleted });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Course not found')).toBeTruthy();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete' }).disabled).toBe(false);
  });

  it('40. disables both buttons while the delete is running', async () => {
    let finish;
    deleteCourse.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderDelete();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' }).disabled).toBe(true));
    expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(true);
    finish({ _id: 'c1', code: 'CSEN 102', name: course.name });
  });

  describe('a course that is in use (409)', () => {
    const message =
      'Cannot delete CSEN 102 because it is a prerequisite of other courses, it is used in course offerings and it appears in academic records (transcripts).';
    const manyPrerequisites = Array.from({ length: 30 }, (_, index) => ({
      path: 'prerequisites',
      message: `CSEN ${9100 + index} (Course ${index + 1})`,
    }));
    const details = [
      ...manyPrerequisites,
      { path: 'offerings', message: '2026/2027 Winter' },
      { path: 'offerings', message: '2026/2027 Spring' },
      { path: 'academicRecords', message: '2026/2027 Winter: 3 record(s)' },
    ];

    async function openBlocked(props = {}) {
      deleteCourse.mockRejectedValue(serverError(409, message, details));
      render(
        <CourseDeleteDialog
          open
          course={course}
          onClose={() => {}}
          onDeleted={() => {}}
          {...props}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      await screen.findByText(message);
    }

    it('41. shows the server message word for word and keeps the dialog open', async () => {
      const onDeleted = vi.fn();
      await openBlocked({ onDeleted });
      expect(screen.getByText(message)).toBeTruthy();
      expect(onDeleted).not.toHaveBeenCalled();
    });

    it('42. lists every entry of a long list (30 courses) inside a scrollable container', async () => {
      await openBlocked();
      const region = screen.getByRole('region', { name: 'What uses this course' });
      for (const { message: entry } of manyPrerequisites)
        expect(within(region).getByText(entry)).toBeTruthy();
      expect(within(region).getAllByRole('listitem')).toHaveLength(30 + 2 + 1);
      expect(getComputedStyle(region).maxHeight).toBe('300px');
      expect(getComputedStyle(region).overflow).toBe('auto');
    });

    it('43. gives each section a heading, without a count', async () => {
      await openBlocked();
      expect(screen.getByText('Prerequisites')).toBeTruthy();
      expect(screen.getByText('Offerings')).toBeTruthy();
      expect(screen.getByText('Academic records')).toBeTruthy();
      expect(screen.queryByText(/\(\d+\)$/)).toBeNull();
    });

    it('44. puts each entry under its own section', async () => {
      await openBlocked();
      const sectionOf = (text) =>
        screen.getByText(text).closest('[role="listitem"]').parentElement.previousSibling
          .textContent;
      expect(sectionOf('CSEN 9100 (Course 1)')).toBe('Prerequisites');
      expect(sectionOf('2026/2027 Spring')).toBe('Offerings');
      expect(sectionOf('2026/2027 Winter: 3 record(s)')).toBe('Academic records');
    });

    it('45. shows only the sections that apply', async () => {
      deleteCourse.mockRejectedValue(
        serverError(409, 'Cannot delete CSEN 102 because it is used in course offerings.', [
          { path: 'offerings', message: '2026/2027 Winter' },
        ]),
      );
      render(<CourseDeleteDialog open course={course} onClose={() => {}} onDeleted={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      await screen.findByText('Offerings');
      expect(screen.queryByText(/^Prerequisites/)).toBeNull();
      expect(screen.queryByText('Academic records')).toBeNull();
    });

    it('46. removes the question, offers Close, and Delete no longer does anything', async () => {
      await openBlocked();
      expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
      expect(screen.queryByText(/This cannot be undone/)).toBeNull();
      expect(deleteCourse).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      expect(deleteCourse).toHaveBeenCalledTimes(1);
    });

    it('47. Close closes the dialog', async () => {
      const onClose = vi.fn();
      await openBlocked({ onClose });
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('48. other errors keep the Delete button, the question and no lists', async () => {
      deleteCourse.mockRejectedValue(serverError(500, 'Database is down'));
      render(<CourseDeleteDialog open course={course} onClose={() => {}} onDeleted={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      expect(await screen.findByText('Database is down')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Delete' }).disabled).toBe(false);
      expect(screen.getByText(/This cannot be undone/)).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'What uses this course' })).toBeNull();
    });
  });
});
