import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import dayjs from 'dayjs';
import { AdminHome, AdvisorHome, CoordinatorHome } from '../src/pages/home/StaffHome';
import { getAdvisingStudents } from '../src/api/advisingStudents';
import { getDraftSetup } from '../src/api/advisingSchedules';
import { listScheduleActivity } from '../src/api/scheduleActivity';
import { listOfferings } from '../src/api/offerings';
import { listFinancialRecords } from '../src/api/financialRecords';
import { getTerms } from '../src/api/terms';

// UI revamp, sixth pass: the staff homes gained the advisor's advising progress and deadline, the Administrator's
// term readiness and failed payments, and recent schedule activity for the Coordinator and Administrator.

const page = (items) =>
  Promise.resolve({ items, meta: { total: items.length, page: 1, pages: 1 } });
vi.mock('../src/hooks/useAuth', () => ({
  default: () => ({ user: { id: 'adv1', role: 'advisor' } }),
}));
vi.mock('../src/api/advisingStudents', () => ({ getAdvisingStudents: vi.fn() }));
vi.mock('../src/api/advisingSchedules', () => ({ getDraftSetup: vi.fn() }));
vi.mock('../src/api/scheduleActivity', () => ({ listScheduleActivity: vi.fn() }));
vi.mock('../src/api/offerings', () => ({ listOfferings: vi.fn() }));
vi.mock('../src/api/financialRecords', () => ({ listFinancialRecords: vi.fn() }));
vi.mock('../src/api/terms', () => ({ getTerms: vi.fn() }));
vi.mock('../src/api/slotChangeReviews', () => ({ listSlotChangeReviews: () => page([]) }));
vi.mock('../src/api/graduationReviews', () => ({ getGraduationReviews: () => page([]) }));
vi.mock('../src/api/extraHoursReversals', () => ({ listCancellationRequests: () => page([]) }));
vi.mock('../src/api/users', () => ({ getUsers: () => page([]) }));
vi.mock('../src/api/courses', () => ({ getCourses: () => page([]) }));
vi.mock('../src/api/students', () => ({ getStudents: () => page([]) }));
vi.mock('../src/api/dashboard', () => ({
  getPendingWorkSummary: () =>
    Promise.resolve({ totals: {}, byRequestType: [], byStudentType: [] }),
  listPendingWorkStudents: () => page([]),
}));

const header = () => null;
const renderIt = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const ACTIVITY = [
  {
    id: 'a1',
    student: { id: 's1', studentId: '61-11872', fullName: 'Mariam Khaled' },
    action: 'reopened',
    staffName: 'Omar Fathy',
    createdAt: '2026-11-17T21:04:47.058Z',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  listScheduleActivity.mockReturnValue(page(ACTIVITY));
});

describe('Advisor home', () => {
  it('shows the advising deadline and the advisor’s students by stage', async () => {
    const mine = (code, workflowStatus) => ({
      _id: code,
      studentId: code,
      advisor: 'adv1',
      workflowStatus,
      user: { fullName: code },
    });
    getAdvisingStudents.mockResolvedValue([
      mine('64-1', 'Not Started'),
      mine('64-2', 'Draft'),
      mine('64-3', 'Pending Approval'),
      mine('64-4', 'Processed'),
      { ...mine('64-5', 'Processed'), advisor: 'someone-else' },
    ]);
    getDraftSetup.mockResolvedValue({
      term: {
        season: 'Winter',
        academicYear: '2026/2027',
        advisingDeadline: dayjs().add(5, 'day').toISOString(),
      },
    });
    renderIt(<AdvisorHome header={header} />);
    expect(await screen.findByText('Advising closes · Winter 2026/2027')).toBeTruthy();
    expect(getDraftSetup).toHaveBeenCalledWith('64-1');
    expect(
      screen.getByRole('img', { name: 'Not started: 1, Drafting: 1, In review: 1, Processed: 1' }),
    ).toBeTruthy();
  });
});

describe('Coordinator home', () => {
  it('lists recent schedule activity, opening the student', async () => {
    renderIt(<CoordinatorHome header={header} />);
    const row = await screen.findByText('Mariam Khaled · 61-11872');
    expect(row.closest('a').getAttribute('href')).toBe('/students/s1');
    expect(listScheduleActivity).toHaveBeenCalledWith({ page: 1, limit: 3 });
  });
});

describe('Administrator home', () => {
  it('shows term readiness, unpublished offerings and failed payments', async () => {
    getTerms.mockResolvedValue([
      {
        _id: 't1',
        season: 'Winter',
        academicYear: '2026/2027',
        teachingStart: dayjs().subtract(30, 'day').toISOString(),
        teachingEnd: dayjs().add(40, 'day').toISOString(),
        advisingDeadline: dayjs().add(5, 'day').toISOString(),
        swapDeadline: dayjs().add(9, 'day').toISOString(),
      },
    ]);
    listOfferings.mockResolvedValue({
      offerings: [{ isPublished: true }, { isPublished: true }, { isPublished: false }],
      meta: { total: 3, page: 1, pages: 1 },
    });
    listFinancialRecords.mockReturnValue(page([{ id: 'f1' }, { id: 'f2' }]));
    renderIt(<AdminHome header={header} />);
    expect(await screen.findByText('2 of 3 in this term')).toBeTruthy();
    expect(screen.getByText('1 unpublished')).toBeTruthy();
    expect(
      (await screen.findByText('1 offering not published yet')).closest('a').getAttribute('href'),
    ).toBe('/offerings/view?term=t1');
    expect(
      screen.getByText('2 failed payments to follow up').closest('a').getAttribute('href'),
    ).toBe('/financial-records?status=failed');
    expect(listFinancialRecords).toHaveBeenCalledWith({ status: 'failed', page: 1, limit: 1 });
    expect(await screen.findByText('Mariam Khaled · 61-11872')).toBeTruthy();
  });
});
