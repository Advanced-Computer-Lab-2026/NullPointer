import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CoursesPage from '../src/pages/courses/CoursesPage';
import ImportCoursesDialog from '../src/pages/courses/ImportCoursesDialog';
import { NotifyProvider } from '../src/ui';
import { getCourses, importCourses } from '../src/api/courses';

// The API module is mocked, so these tests exercise the real screens without a server.
vi.mock('../src/api/courses', () => ({
  getCourses: vi.fn(),
  getCourse: vi.fn(),
  getAllCourses: vi.fn(),
  createCourse: vi.fn(),
  updateCourse: vi.fn(),
  deleteCourse: vi.fn(),
  importCourses: vi.fn(),
}));

const MB = 1024 * 1024;

// The shape of an error that axios raises for a failed request.
const serverError = (status, message, details) =>
  Object.assign(new Error(message), {
    isAxiosError: true,
    response: { status, data: { success: false, message, details } },
  });

const emptyPage = { courses: [], meta: { page: 1, limit: 10, total: 0, pages: 1 } };

const csvFile = (name = 'courses.csv') =>
  new File(['code,name\nCSEN 102,Intro'], name, { type: 'text/csv' });

// A file that claims to have this many bytes, without allocating them.
const fileOfSize = (name, bytes) => {
  const file = csvFile(name);
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
};

const pick = (file) =>
  fireEvent.change(screen.getByLabelText('CSV file'), { target: { files: [file] } });
const importButton = () => screen.getByRole('button', { name: 'Import' });

const renderDialog = (props = {}) =>
  render(<ImportCoursesDialog onClose={() => {}} onImported={() => {}} {...props} />);

// The page shows its messages through the notification provider and keeps its page number in the URL.
const renderPage = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <CoursesPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

async function openFromPage() {
  renderPage();
  await screen.findByText('No courses yet');
  fireEvent.click(screen.getByRole('button', { name: 'Import CSV' }));
  return screen.findByText('Import courses from a CSV file');
}

beforeEach(() => {
  vi.resetAllMocks();
  getCourses.mockResolvedValue(emptyPage);
});

describe('REQ-128 - import courses from a CSV file (client)', () => {
  describe('opening the dialog', () => {
    it('1. the Import CSV button opens the import dialog', async () => {
      await openFromPage();
      expect(screen.getByRole('button', { name: 'Choose CSV file' })).toBeTruthy();
    });

    it('2. Import without a file says to choose one and sends nothing', () => {
      renderDialog();
      expect(importButton().disabled).toBe(false);
      fireEvent.click(importButton());
      expect(screen.getByText('Choose a CSV file to import')).toBeTruthy();
      expect(importCourses).not.toHaveBeenCalled();
    });

    it('3. lists the required and optional columns and how to write cells', () => {
      renderDialog();
      const columns = screen.getByText(/Required columns:/).closest('p').textContent;
      for (const column of [
        'code',
        'name',
        'creditHours',
        'type',
        'majors',
        'recommendedSemesters',
        'offeringSeasons',
        'prerequisites',
        'lectureHours',
        'tutorialHours',
        'labHours',
      ]) {
        expect(columns).toContain(column);
      }
      expect(screen.getByText(/CSEN:1\|DMET:2/)).toBeTruthy();
      expect(screen.getByText(/prerequisites column must\s+exist/)).toBeTruthy();
    });

    it('4. the template link points to the template file', () => {
      renderDialog();
      const link = screen.getByRole('link', { name: 'Download template' });
      expect(link.getAttribute('href')).toBe('/course-import-template.csv');
      expect(link.hasAttribute('download')).toBe(true);
    });
  });

  describe('choosing a file', () => {
    it('5. shows the name and size of the chosen file and enables Import', () => {
      renderDialog();
      pick(fileOfSize('my courses.csv', 2048));
      expect(screen.getByText('my courses.csv (2.0 KB)')).toBeTruthy();
      expect(importButton().disabled).toBe(false);
    });

    it('6. rejects a file that is not a .csv without calling the server', () => {
      renderDialog();
      pick(csvFile('courses.txt'));
      expect(screen.getByText('Only .csv files can be imported')).toBeTruthy();
      fireEvent.click(importButton());
      expect(screen.getByText('Only .csv files can be imported')).toBeTruthy();
      expect(importCourses).not.toHaveBeenCalled();
    });

    it('7. accepts a large file: there is no size limit', () => {
      renderDialog();
      pick(fileOfSize('big.csv', 50 * MB));
      expect(screen.getByText('big.csv (50.0 MB)')).toBeTruthy();
      expect(importButton().disabled).toBe(false);
    });

    it('8. accepts any .csv name, in any case', () => {
      renderDialog();
      pick(fileOfSize('Any Name (1).CSV', 2048));
      expect(screen.getByText('Any Name (1).CSV (2.0 KB)')).toBeTruthy();
      expect(importButton().disabled).toBe(false);
    });

    it('9. a valid file clears the message of an earlier bad file', () => {
      renderDialog();
      pick(csvFile('courses.txt'));
      expect(screen.getByText('Only .csv files can be imported')).toBeTruthy();
      pick(csvFile('courses.csv'));
      expect(screen.queryByText('Only .csv files can be imported')).toBeNull();
      expect(importButton().disabled).toBe(false);
    });
  });

  describe('importing', () => {
    it('10. sends the chosen file to the server', async () => {
      importCourses.mockResolvedValue({ created: 1, updated: 0, total: 1 });
      renderDialog();
      const file = csvFile();
      pick(file);
      fireEvent.click(importButton());
      await waitFor(() => expect(importCourses).toHaveBeenCalledWith(file));
      expect(importCourses).toHaveBeenCalledTimes(1);
    });

    it('11. shows a spinner, disables the buttons and blocks a double submit while it runs', async () => {
      let finish;
      importCourses.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      renderDialog();
      pick(csvFile());
      fireEvent.click(importButton());
      await waitFor(() => expect(importButton().disabled).toBe(true));
      expect(within(importButton()).getByRole('progressbar')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(true);
      fireEvent.click(importButton());
      expect(importCourses).toHaveBeenCalledTimes(1);
      finish({ created: 1, updated: 0, total: 1 });
    });

    it('12. on success it hands the result to the page', async () => {
      const onImported = vi.fn();
      importCourses.mockResolvedValue({ created: 2, updated: 1, total: 3 });
      renderDialog({ onImported });
      pick(csvFile());
      fireEvent.click(importButton());
      await waitFor(() =>
        expect(onImported).toHaveBeenCalledWith({ created: 2, updated: 1, total: 3 }),
      );
    });

    it('13. on success the page closes the dialog, reloads the table and shows the result as a notification', async () => {
      importCourses.mockResolvedValue({ created: 2, updated: 1, total: 3 });
      await openFromPage();
      pick(csvFile());
      fireEvent.click(importButton());
      await waitFor(() => expect(screen.queryByText('Import courses from a CSV file')).toBeNull());
      await waitFor(() => expect(getCourses).toHaveBeenCalledTimes(2));
      expect(await screen.findByText('Imported 3 course(s): 2 created, 1 updated.')).toBeTruthy();
    });

    it('13b. after an import the table stays on the page it was on', async () => {
      importCourses.mockResolvedValue({ created: 0, updated: 3, total: 3 });
      const course = {
        _id: 'c1',
        code: 'CSEN 102',
        name: 'Intro',
        type: 'core',
        creditHours: 3,
        majors: ['CSEN'],
        offeringSeasons: ['Fall'],
      };
      getCourses.mockResolvedValue({
        courses: [course],
        meta: { page: 1, limit: 10, total: 45, pages: 5 },
      });
      renderPage();
      await waitFor(() => expect(getCourses).toHaveBeenCalledWith({ page: 1, limit: 10 }));
      fireEvent.click(await screen.findByRole('button', { name: /next page/i }));
      await waitFor(() => expect(getCourses).toHaveBeenLastCalledWith({ page: 2, limit: 10 }));
      fireEvent.click(screen.getByRole('button', { name: 'Import CSV' }));
      await screen.findByText('Import courses from a CSV file');
      pick(csvFile());
      fireEvent.click(importButton());
      await waitFor(() => expect(getCourses).toHaveBeenLastCalledWith({ page: 2, limit: 10 }));
    });
  });

  describe('when the import fails', () => {
    const details = [
      { path: 'row 3: creditHours', message: 'creditHours must be a number' },
      { path: 'row 5: type', message: 'type must be one of [core, elective, huma]' },
    ];

    it('14. lists every invalid row with its path and message, and keeps the dialog and the file', async () => {
      importCourses.mockRejectedValue(
        serverError(400, 'Import failed: 2 invalid row(s), nothing was imported', details),
      );
      renderDialog();
      pick(csvFile('rows.csv'));
      fireEvent.click(importButton());
      expect(await screen.findByText('Import failed, nothing was imported')).toBeTruthy();
      const table = screen.getByRole('table', { name: 'Import errors' });
      expect(within(table).getByText('row 3: creditHours')).toBeTruthy();
      expect(within(table).getByText('creditHours must be a number')).toBeTruthy();
      expect(within(table).getByText('row 5: type')).toBeTruthy();
      expect(screen.getByText(/rows\.csv/)).toBeTruthy();
      expect(importButton().disabled).toBe(false);
    });

    it('15. lists every error the server sends, however many there are', async () => {
      const message = 'Import failed: 150 invalid row(s), nothing was imported';
      const many = Array.from({ length: 150 }, (_, index) => ({
        path: `row ${index + 2}: type`,
        message: 'bad type',
      }));
      importCourses.mockRejectedValue(serverError(400, message, many));
      renderDialog();
      pick(csvFile());
      fireEvent.click(importButton());
      expect(await screen.findByText('Import failed, nothing was imported')).toBeTruthy();
      expect(
        within(screen.getByRole('table', { name: 'Import errors' })).getAllByText('bad type'),
      ).toHaveLength(150);
    });

    it('16. shows the server message when a 400 has no row list (for example a missing column)', async () => {
      const message = 'The CSV file is missing the required column(s): prerequisites';
      importCourses.mockRejectedValue(serverError(400, message));
      renderDialog();
      pick(csvFile());
      fireEvent.click(importButton());
      expect(await screen.findByText(message)).toBeTruthy();
      expect(screen.queryByRole('table', { name: 'Import errors' })).toBeNull();
    });

    it('17. shows the generic message for a 403', async () => {
      importCourses.mockRejectedValue(serverError(403, 'You do not have permission to do this'));
      renderDialog();
      pick(csvFile());
      fireEvent.click(importButton());
      expect(await screen.findByText('You do not have permission to do this')).toBeTruthy();
    });

    it('18. shows the generic message for a network error', async () => {
      importCourses.mockRejectedValue(
        Object.assign(new Error('Network Error'), { isAxiosError: true }),
      );
      renderDialog();
      pick(csvFile());
      fireEvent.click(importButton());
      expect(await screen.findByText('Network Error')).toBeTruthy();
    });

    it('19. lets the administrator try again after a failure', async () => {
      importCourses.mockRejectedValueOnce(serverError(500, 'Database is down'));
      importCourses.mockResolvedValueOnce({ created: 1, updated: 0, total: 1 });
      const onImported = vi.fn();
      renderDialog({ onImported });
      pick(csvFile());
      fireEvent.click(importButton());
      await screen.findByText('Database is down');
      fireEvent.click(importButton());
      await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
      expect(importCourses).toHaveBeenCalledTimes(2);
    });
  });

  describe('closing and re-opening', () => {
    it('20. Cancel closes the dialog', () => {
      const onClose = vi.fn();
      renderDialog({ onClose });
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('21. opening the dialog again starts with no file and no errors', async () => {
      importCourses.mockRejectedValue(
        serverError(400, 'Import failed: 1 invalid row(s), nothing was imported', [
          { path: 'row 2: type', message: 'bad type' },
        ]),
      );
      await openFromPage();
      pick(csvFile('old.csv'));
      fireEvent.click(importButton());
      await screen.findByText('Import failed, nothing was imported');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByText('Import courses from a CSV file')).toBeNull());

      fireEvent.click(screen.getByRole('button', { name: 'Import CSV' }));
      await screen.findByText('Import courses from a CSV file');
      expect(screen.queryByText('Import failed, nothing was imported')).toBeNull();
      expect(screen.queryByText(/old\.csv/)).toBeNull();
      fireEvent.click(importButton());
      expect(screen.getByText('Choose a CSV file to import')).toBeTruthy();
      expect(importCourses).toHaveBeenCalledTimes(1);
    });
  });
});
