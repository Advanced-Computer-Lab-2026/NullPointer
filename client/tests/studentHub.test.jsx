import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import StudentHub from '../src/components/StudentHub';
import { AuthContext } from '../src/context/AuthContext';
import { getStudentSchedule } from '../src/api/schedules';
import { draftAction } from '../src/utils/studentHub';
import { ROLES } from '../src/utils/constants';

// UI revamp (PM feedback week): the student hub. The staff lookup pages (Student schedules, Advising summary, Academic
// history) became tabs of the student's own page; each tab shows only for the roles its page allows.

vi.mock('../src/api/schedules', () => ({ getStudentSchedule: vi.fn() }));
vi.mock('../src/api/advisingStudents', () => ({ getAdvisingStudentSummary: vi.fn(() => new Promise(() => {})) }));
vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn(() => new Promise(() => {})) }));

function Location() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

const renderHub = (role, { advising = true, entry = '/students/s1' } = {}) =>
  render(
    <AuthContext.Provider value={{ user: { role, fullName: 'Staff' }, loading: false }}>
      <MemoryRouter initialEntries={[entry]}>
        <StudentHub student={{ id: 's1', studentId: '64-10001', advising }} overview={<p>Overview content</p>} />
        <Location />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  getStudentSchedule.mockResolvedValue({
    status: 'processed',
    groupNumber: 2,
    term: { season: 'Winter', academicYear: '2026/2027' },
    days: [{ day: 'Sunday', isDayOff: false, sessions: [{ offeringId: 'o1', courseCode: 'CSEN 701', creditHours: 4, type: 'lecture', groupNumber: 1, startTime: '08:15', endTime: '09:45', room: 'H1' }] }],
  });
});

describe('StudentHub tabs', () => {
  it('shows all four tabs to an advisor for an advising student, opening on Overview', () => {
    renderHub(ROLES.ADVISOR);
    expect(tabNames()).toEqual(['Overview', 'Schedule', 'Advising summary', 'Academic history']);
    expect(screen.getByText('Overview content')).toBeTruthy();
  });

  it('gives an administrator no Academic history tab (REQ-054 to 056 are advisor and coordinator only)', () => {
    renderHub(ROLES.ADMINISTRATOR);
    expect(tabNames()).toEqual(['Overview', 'Schedule', 'Advising summary']);
  });

  it('shows only Overview and Schedule for a normal student', () => {
    renderHub(ROLES.COORDINATOR, { advising: false });
    expect(tabNames()).toEqual(['Overview', 'Schedule']);
  });

  it('opens the Schedule tab from the URL and loads that student\'s week (REQ-031)', async () => {
    renderHub(ROLES.COORDINATOR, { entry: '/students/s1?tab=schedule' });
    await waitFor(() => expect(getStudentSchedule).toHaveBeenCalledWith('64-10001'));
    expect(await screen.findByText('CSEN 701 · 4 CH')).toBeTruthy();
    expect(screen.queryByText('Overview content')).toBeNull();
  });

  it('keeps the chosen tab in the URL', () => {
    renderHub(ROLES.ADVISOR);
    fireEvent.click(screen.getByRole('tab', { name: 'Advising summary' }));
    expect(screen.getByTestId('location').textContent).toBe('?tab=summary');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByTestId('location').textContent).toBe('');
  });

  it('shows the overview alone when the role has no other tab', () => {
    renderHub(ROLES.NORMAL_STUDENT);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText('Overview content')).toBeTruthy();
  });
});

describe('draftAction (the main button of an advising student)', () => {
  it('creates a draft for a student who has not started, through Advising schedules', () => {
    expect(draftAction('Not Started', '64-10001')).toEqual({
      label: 'Create draft',
      to: '/advising-schedules?studentId=64-10001',
      crumb: 'Create draft',
    });
  });

  it('continues an open draft in the draft editor', () => {
    expect(draftAction('Draft', '64-10001').to).toBe('/advising-schedules/64-10001/draft');
    expect(draftAction('Draft', '64-10001').label).toBe('Continue draft');
  });

  it('opens the draft once it is ready for review or processed', () => {
    expect(draftAction('Ready for Student Review', '64-10001').label).toBe('Open draft');
  });
});
