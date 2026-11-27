import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import SearchByIdPage from '../src/pages/searchById/SearchByIdPage';
import { tabsForRole } from '../src/pages/searchById/searchTabs';
import { findAdvisingStudent } from '../src/api/advisingStudents';
import { getStudents } from '../src/api/students';
import navItems, { sidebarEntries, itemsForRole } from '../src/layouts/navItems';

// Search by ID (UI revamp): each tab takes a student ID and opens the existing page that does the work.
let role = 'coordinator';
vi.mock('../src/hooks/useAuth', () => ({ default: () => ({ user: { role } }) }));
vi.mock('../src/api/advisingStudents', () => ({ findAdvisingStudent: vi.fn() }));
vi.mock('../src/api/students', () => ({ getStudents: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const notFound = () =>
  Object.assign(new Error('nf'), {
    response: { status: 404, data: { message: 'No advising student has this student ID' } },
  });

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderAt(entry) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/search-by-id" element={<SearchByIdPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submit(code) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Student ID' }), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole('button', { name: /open/i }));
  return (await screen.findByTestId('where')).textContent;
}

describe('Search by ID', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    role = 'coordinator';
  });

  it('shows the tabs each role may use', () => {
    expect(tabsForRole('administrator').map((t) => t.key)).toEqual([
      'schedules',
      'student',
      'advising-summary',
    ]);
    expect(tabsForRole('advisor').map((t) => t.key)).toEqual([
      'schedules',
      'student',
      'advising-summary',
      'academic-history',
      'bachelor-project',
    ]);
    expect(tabsForRole('normal_student')).toEqual([]);
  });

  it('is a sidebar link for staff only, right under Home', () => {
    for (const staff of ['advisor', 'coordinator', 'administrator']) {
      const entries = sidebarEntries(itemsForRole(staff, navItems));
      expect(entries.find((e) => e.path === '/search-by-id')?.top).toBe(true);
    }
    expect(itemsForRole('normal_student', navItems).some((i) => i.path === '/search-by-id')).toBe(
      false,
    );
  });

  it('rejects a badly formed ID before calling the server', () => {
    renderAt('/search-by-id');
    fireEvent.change(screen.getByRole('textbox', { name: 'Student ID' }), {
      target: { value: '6410001' },
    });
    expect(screen.getByText('Student IDs look like 64-10001')).toBeTruthy();
    expect(screen.getByRole('button', { name: /open schedule/i }).disabled).toBe(true);
  });

  it('opens the advising schedule for an advising student', async () => {
    findAdvisingStudent.mockResolvedValue({ id: 'abc', studentId: '64-10001' });
    renderAt('/search-by-id?tab=schedules');
    expect(await submit('64-10001')).toBe('/advising-schedules?studentId=64-10001');
  });

  it('opens Student schedules for a student who is not advising', async () => {
    findAdvisingStudent.mockRejectedValue(notFound());
    renderAt('/search-by-id?tab=schedules');
    expect(await submit('64-10002')).toBe('/student-schedules?studentId=64-10002');
  });

  it('sends administrators straight to Student schedules', async () => {
    role = 'administrator';
    renderAt('/search-by-id');
    expect(await submit('64-10001')).toBe('/student-schedules?studentId=64-10001');
    expect(findAdvisingStudent).not.toHaveBeenCalled();
  });

  it('opens the student hub by exact ID for coordinators', async () => {
    getStudents.mockResolvedValue({
      items: [
        { _id: 'x1', studentId: '64-100011' },
        { _id: 'x2', studentId: '64-10001' },
      ],
    });
    renderAt('/search-by-id?tab=student');
    expect(await submit('64-10001')).toBe('/students/x2');
  });

  it('opens the advising student details for advisors', async () => {
    role = 'advisor';
    findAdvisingStudent.mockResolvedValue({ id: 'abc', studentId: '64-10001' });
    renderAt('/search-by-id?tab=student');
    expect(await submit('64-10001')).toBe('/advising-students/abc');
  });

  it('shows the error and stays on the page when no advising student matches', async () => {
    findAdvisingStudent.mockRejectedValue(notFound());
    renderAt('/search-by-id?tab=advising-summary');
    fireEvent.change(screen.getByRole('textbox', { name: 'Student ID' }), {
      target: { value: '99-99999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /open summary/i }));
    expect(await screen.findByText('No advising student has this student ID')).toBeTruthy();
    expect(screen.queryByTestId('where')).toBeNull();
  });

  it('opens academic history by code', async () => {
    role = 'advisor';
    renderAt('/search-by-id?tab=academic-history');
    expect(await submit('64-10001')).toBe('/academic-history/64-10001');
  });
});
