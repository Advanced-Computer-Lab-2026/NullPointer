import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthContext } from '../src/context/AuthContext';
import { NotifyProvider } from '../src/ui';
import AdvisingStudentDetailsPage from '../src/pages/advisingStudents/AdvisingStudentDetailsPage';
import {
  getAdvisingStudentDetails,
  getAdvisingStudentPreferences,
  getAdvisingStudentSummary,
} from '../src/api/advisingStudents';

// REQ-083: "Request extra hours" shows only to the advisor assigned to the student (compared by id, not by email).
vi.mock('../src/api/advisingStudents', () => ({
  getAdvisingStudentDetails: vi.fn(),
  getAdvisingStudentPreferences: vi.fn(),
  getAdvisingStudentSummary: vi.fn(),
}));
vi.mock('../src/api/extraHours', () => ({
  getRequestOptions: vi.fn(),
  requestExtraHours: vi.fn(),
}));
vi.mock('../src/api/http', () => ({ default: {}, getErrorMessage: () => 'Network error' }));

const student = (advisor) => ({
  studentId: '64-10001',
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg' },
  advisor,
});

function PlanLocation() {
  return <div data-testid="plan-search">{useLocation().search}</div>;
}

const renderAs = (user) =>
  render(
    <AuthContext.Provider value={{ user }}>
      <NotifyProvider>
        <MemoryRouter initialEntries={['/advising-students/s1']}>
          <Routes>
            <Route path="/advising-students/:id" element={<AdvisingStudentDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </NotifyProvider>
    </AuthContext.Provider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  getAdvisingStudentPreferences.mockResolvedValue({ submitted: false });
  getAdvisingStudentSummary.mockResolvedValue(null);
});

describe('Request extra hours button (REQ-083)', () => {
  it('shows to the assigned advisor', async () => {
    getAdvisingStudentDetails.mockResolvedValue(
      student({ _id: 'a1', fullName: 'Hana Adel', email: 'hana@guc.edu.eg' }),
    );
    renderAs({ id: 'a1', role: 'advisor', email: 'other@guc.edu.eg' });
    expect(await screen.findByRole('button', { name: 'Request extra hours' })).toBeTruthy();
  });

  it('is hidden from another advisor, even with the same email text elsewhere', async () => {
    getAdvisingStudentDetails.mockResolvedValue(
      student({ _id: 'a1', fullName: 'Hana Adel', email: 'hana@guc.edu.eg' }),
    );
    renderAs({ id: 'a2', role: 'advisor', email: 'hana@guc.edu.eg' });
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Request extra hours' })).toBeNull();
  });

  it('is hidden when the student has no advisor', async () => {
    getAdvisingStudentDetails.mockResolvedValue(student(null));
    renderAs({ id: 'a1', role: 'advisor' });
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Request extra hours' })).toBeNull();
  });
});

// REQ-053: the graduation plan starts from the student's page, with the student already chosen.
describe('Go to graduation plan button (REQ-053)', () => {
  const advisorOf = { _id: 'a1', fullName: 'Hana Adel', email: 'hana@guc.edu.eg' };

  it('shows to an advisor and opens the plan page with the student in the URL', async () => {
    getAdvisingStudentDetails.mockResolvedValue(student(advisorOf));
    render(
      <AuthContext.Provider value={{ user: { id: 'a2', role: 'advisor' } }}>
        <NotifyProvider>
          <MemoryRouter initialEntries={['/advising-students/s1']}>
            <Routes>
              <Route path="/advising-students/:id" element={<AdvisingStudentDetailsPage />} />
              <Route path="/graduation-plans/new" element={<PlanLocation />} />
            </Routes>
          </MemoryRouter>
        </NotifyProvider>
      </AuthContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Go to graduation plan' }));
    expect((await screen.findByTestId('plan-search')).textContent).toBe('?studentId=64-10001');
  });

  it.each(['coordinator', 'advising_student', 'admin'])(
    'is hidden from the %s role',
    async (role) => {
      getAdvisingStudentDetails.mockResolvedValue(student(advisorOf));
      renderAs({ id: 'u1', role });
      expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Go to graduation plan' })).toBeNull();
    },
  );
});

// REQ-058: a failure in the preferences must not hide the student's details.
describe('Scheduling preferences loading (REQ-058)', () => {
  it('keeps the student details and offers a retry when the preferences fail', async () => {
    getAdvisingStudentDetails.mockResolvedValue(
      student({ _id: 'a1', fullName: 'Hana Adel', email: 'hana@guc.edu.eg' }),
    );
    getAdvisingStudentPreferences
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ submitted: false });
    renderAs({ id: 'a2', role: 'advisor' });
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(await screen.findByText('Could not load preferences')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/has not submitted scheduling preferences/)).toBeTruthy();
    expect(getAdvisingStudentPreferences).toHaveBeenCalledTimes(2);
  });
});
