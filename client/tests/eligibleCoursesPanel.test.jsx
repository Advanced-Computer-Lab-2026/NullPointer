import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import EligibleCoursesPanel from '../src/components/draft/EligibleCoursesPanel';
import { getEligibleCourses } from '../src/api/eligibleCourses';
import http from '../src/api/http';

vi.mock('../src/api/http', () => ({
  default: { get: vi.fn() },
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const term = { id: 't1', academicYear: '2026/2027', season: 'Winter' };
const databases = {
  offeringId: 'o1',
  code: 'CSEN 601',
  name: 'Databases',
  type: 'core',
  creditHours: 6,
  lectureHours: 3,
  tutorialHours: 1,
  labHours: 2,
  majors: ['CSEN', 'DMET'],
  recommendedSemester: 6,
  recommendedSemesters: [
    { major: 'CSEN', semester: 6 },
    { major: 'DMET', semester: 4 },
  ],
  offeringSeasons: ['Winter', 'Spring'],
  prerequisites: ['CSEN 501', 'CSEN 502'],
};
const art = {
  offeringId: 'o2',
  code: 'HUMA 201',
  name: 'Art history',
  type: 'huma',
  creditHours: 4,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  majors: ['CSEN'],
  recommendedSemester: null,
  recommendedSemesters: [],
  offeringSeasons: ['Winter'],
  prerequisites: [],
};
const reply = (items, meta = { page: 1, limit: 20, total: items.length, pages: 1 }) => ({
  data: { data: { student: { studentId: '64-10001' }, term, items, meta } },
});

beforeEach(() => {
  vi.clearAllMocks();
  http.get.mockResolvedValue(reply([databases, art]));
});

describe('getEligibleCourses API wrapper', () => {
  it('calls the student URL, sends only non-empty params and returns res.data.data', async () => {
    const result = await getEligibleCourses('64-10001', { termId: '', page: 2, limit: undefined });
    expect(http.get).toHaveBeenCalledWith('/eligible-courses/students/64-10001', {
      params: { page: 2 },
    });
    expect(result.items).toEqual([databases, art]);
    expect(result.term).toEqual(term);
  });
});

describe('EligibleCoursesPanel (REQ-070)', () => {
  it('shows skeleton rows while loading', () => {
    http.get.mockReturnValue(new Promise(() => {}));
    render(<EligibleCoursesPanel studentId="64-10001" />);
    expect(screen.getByRole('heading', { name: 'Eligible courses' })).toBeTruthy();
    expect(document.querySelector('table[aria-busy="true"]')).toBeTruthy();
    expect(screen.queryByText('Databases')).toBeNull();
  });

  it('shows every field of the course: 11 columns and one row per course', async () => {
    render(<EligibleCoursesPanel studentId="64-10001" termId="t1" />);
    await screen.findByText('Databases');
    expect(http.get).toHaveBeenCalledWith('/eligible-courses/students/64-10001', {
      params: { termId: 't1', page: 1 },
    });
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Code',
      'Course',
      'Type',
      'Credit hours',
      'Lecture hours',
      'Tutorial hours',
      'Lab hours',
      'Majors',
      'Recommended semester',
      'Offered in',
      'Prerequisites',
    ]);
    // Cells in column order: code, name, type, credit, lecture, tutorial, lab, majors, semesters, seasons, prerequisites.
    const cells = (title) =>
      [...screen.getByText(title).closest('tr').querySelectorAll('td')].map((cell) => cell.textContent);
    expect(cells('Databases')).toEqual([
      'CSEN 601',
      'Databases',
      'Core',
      '6',
      '3',
      '1',
      '2',
      'CSEN, DMET',
      'CSEN 6, DMET 4',
      'Winter, Spring',
      'CSEN 501, CSEN 502',
    ]);
    expect(cells('Art history')).toEqual([
      'HUMA 201',
      'Art history',
      'Humanities',
      '4',
      '2',
      '2',
      '0',
      'CSEN',
      '—',
      'Winter',
      'None',
    ]);
    expect(screen.getByText(/Winter 2026\/2027/)).toBeTruthy();
  });

  it('does not send termId when none is given', async () => {
    render(<EligibleCoursesPanel studentId="64-10001" />);
    await screen.findByText('Databases');
    expect(http.get).toHaveBeenCalledWith('/eligible-courses/students/64-10001', {
      params: { page: 1 },
    });
  });

  it('shows an empty state when no course is eligible', async () => {
    http.get.mockResolvedValue(reply([], { page: 1, limit: 20, total: 0, pages: 0 }));
    render(<EligibleCoursesPanel studentId="64-10001" />);
    expect(await screen.findByText('No eligible courses')).toBeTruthy();
  });

  it('shows the server error and loads again when Try again is clicked', async () => {
    http.get.mockRejectedValueOnce({ response: { data: { message: 'No academic term is open for advising' } } });
    render(<EligibleCoursesPanel studentId="64-10001" />);
    expect(await screen.findByText('No academic term is open for advising')).toBeTruthy();
    expect(screen.queryByText('Databases')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Databases')).toBeTruthy();
    expect(http.get).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('No academic term is open for advising')).toBeNull();
  });

  it('asks the server for page 2 when page 2 is clicked', async () => {
    http.get.mockResolvedValueOnce(reply([databases], { page: 1, limit: 20, total: 21, pages: 2 }));
    http.get.mockResolvedValueOnce(reply([art], { page: 2, limit: 20, total: 21, pages: 2 }));
    render(<EligibleCoursesPanel studentId="64-10001" />);
    await screen.findByText('Databases');

    fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }));
    expect(await screen.findByText('Art history')).toBeTruthy();
    await waitFor(() =>
      expect(http.get).toHaveBeenLastCalledWith('/eligible-courses/students/64-10001', {
        params: { page: 2 },
      }),
    );
    expect(screen.queryByText('Databases')).toBeNull();
  });
});

// ---------- full coverage: fallbacks in the cells, page reset, and answers that arrive too late ----------

// A promise the test resolves or rejects by hand, to control when the server "answers".
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('EligibleCoursesPanel cell fallbacks', () => {
  it('shows an unknown type as sent, a missing type and empty lists as —', async () => {
    const project = {
      ...art,
      offeringId: 'o3',
      code: 'CSEN 999',
      name: 'Bachelor project',
      type: 'project', // not a known type label
      majors: [],
      offeringSeasons: [],
    };
    const untyped = { ...art, offeringId: 'o4', code: 'CSEN 998', name: 'Untyped course', type: undefined, majors: undefined };
    http.get.mockResolvedValue(reply([project, untyped]));
    render(<EligibleCoursesPanel studentId="64-10001" />);
    await screen.findByText('Bachelor project');
    const cells = (title) =>
      [...screen.getByText(title).closest('tr').querySelectorAll('td')].map((cell) => cell.textContent);
    // columns: code, name, type, credit, lecture, tutorial, lab, majors, semesters, seasons, prerequisites
    expect(cells('Bachelor project')).toEqual(['CSEN 999', 'Bachelor project', 'project', '4', '2', '2', '0', '—', '—', '—', 'None']);
    expect(cells('Untyped course')).toEqual(['CSEN 998', 'Untyped course', '—', '4', '2', '2', '0', '—', '—', 'Winter', 'None']);
  });
});

describe('EligibleCoursesPanel when the student or term changes', () => {
  it('goes back to page 1 for a different student', async () => {
    http.get.mockResolvedValue(reply([databases], { page: 1, limit: 20, total: 21, pages: 2 }));
    const { rerender } = render(<EligibleCoursesPanel studentId="64-10001" />);
    await screen.findByText('Databases');
    fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }));
    await waitFor(() =>
      expect(http.get).toHaveBeenLastCalledWith('/eligible-courses/students/64-10001', { params: { page: 2 } }),
    );

    rerender(<EligibleCoursesPanel studentId="64-10002" />);
    await waitFor(() =>
      expect(http.get).toHaveBeenLastCalledWith('/eligible-courses/students/64-10002', { params: { page: 1 } }),
    );
  });

  it('ignores a late answer for the previous student', async () => {
    const old = deferred();
    http.get.mockReturnValueOnce(old.promise).mockResolvedValueOnce(reply([art]));
    const { rerender } = render(<EligibleCoursesPanel studentId="64-10001" />);
    rerender(<EligibleCoursesPanel studentId="64-10002" />);
    expect(await screen.findByText('Art history')).toBeTruthy();

    old.resolve(reply([databases])); // the first student's answer arrives after the switch
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByText('Databases')).toBeNull();
    expect(screen.getByText('Art history')).toBeTruthy();
  });

  it('ignores a late error for the previous student', async () => {
    const old = deferred();
    http.get.mockReturnValueOnce(old.promise).mockResolvedValueOnce(reply([art]));
    const { rerender } = render(<EligibleCoursesPanel studentId="64-10001" />);
    rerender(<EligibleCoursesPanel studentId="64-10002" />);
    expect(await screen.findByText('Art history')).toBeTruthy();

    old.reject({ response: { data: { message: 'Old request failed' } } });
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByText('Old request failed')).toBeNull();
    expect(screen.getByText('Art history')).toBeTruthy();
  });
});

// REQ-060: in the student bachelor term the server lists only the project courses and says why
describe('EligibleCoursesPanel in the bachelor term (REQ-060)', () => {
  it('shows the bachelor term note above the list', async () => {
    const message = 'This is the student bachelor term. Only the bachelor project courses can be taken: CSEN 601.';
    http.get.mockResolvedValue({
      data: {
        data: {
          student: { studentId: '64-10001' },
          term,
          bachelorTerm: { message },
          items: [databases],
          meta: { page: 1, limit: 20, total: 1, pages: 1 },
        },
      },
    });
    render(<EligibleCoursesPanel studentId='64-10001' termId='t1' />);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByText('Bachelor term')).toBeTruthy();
  });

  it('shows no note in a normal term', async () => {
    render(<EligibleCoursesPanel studentId='64-10001' termId='t1' />);
    await screen.findByText('Databases');
    expect(screen.queryByText('Bachelor term')).toBeNull();
  });
});
