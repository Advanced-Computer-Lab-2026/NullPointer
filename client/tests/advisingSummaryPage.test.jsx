import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdvisingSummaryPage from '../src/pages/advisingStudents/AdvisingSummaryPage';
import { findAdvisingStudent, getAdvisingStudentSummary } from '../src/api/advisingStudents';

// REQ-059: the advising summary page (find one student by ID, then show the summary).
vi.mock('../src/api/advisingStudents', () => ({
  findAdvisingStudent: vi.fn(),
  getAdvisingStudentSummary: vi.fn(),
}));
vi.mock('../src/api/http', () => ({ default: {}, getErrorMessage: (e) => e?.message ?? 'Network error' }));

const summary = (overrides = {}) => ({
  student: {
    studentId: '64-10001',
    fullName: 'Ahmed Hassan',
    email: 'ahmed@student.guc.edu.eg',
    major: 'CS',
    currentSemester: 4,
  },
  advisingReason: ['Transfer'],
  creditHourAllowance: { hours: 34, standardHours: 34, onProbation: false, canReceiveIncrease: true },
  scheduleStatus: 'Draft',
  bachelorProject: { eligible: true, reasons: [] },
  ...overrides,
});

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/advising-summary" element={<AdvisingSummaryPage />} />
        <Route path="/advising-summary/:id" element={<AdvisingSummaryPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Advising summary: finding a student', () => {
  it('asks for a student ID and does not call the server when it is empty', () => {
    renderAt('/advising-summary');
    fireEvent.click(screen.getByRole('button', { name: 'Find student' }));
    expect(screen.getByText('Enter a student ID')).toBeTruthy();
    expect(findAdvisingStudent).not.toHaveBeenCalled();
  });

  it('shows the server message when no student matches', async () => {
    findAdvisingStudent.mockRejectedValue(new Error('No advising student has this student ID'));
    renderAt('/advising-summary');
    fireEvent.change(screen.getByLabelText('Student ID'), { target: { value: '99-99999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find student' }));
    expect(await screen.findByText('No advising student has this student ID')).toBeTruthy();
    expect(findAdvisingStudent).toHaveBeenCalledWith('99-99999');
  });

  it('opens the summary of the student that was found', async () => {
    findAdvisingStudent.mockResolvedValue({ id: 's1', studentId: '64-10001', fullName: 'Ahmed Hassan' });
    getAdvisingStudentSummary.mockResolvedValue(summary());
    renderAt('/advising-summary');
    fireEvent.change(screen.getByLabelText('Student ID'), { target: { value: ' 64-10001 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find student' }));
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(findAdvisingStudent).toHaveBeenCalledWith('64-10001');
    expect(getAdvisingStudentSummary).toHaveBeenCalledWith('s1');
  });
});

describe('Advising summary: the summary of one student', () => {
  it('shows loading, then reasons, allowance, schedule status and eligibility', async () => {
    getAdvisingStudentSummary.mockResolvedValue(summary());
    renderAt('/advising-summary/s1');
    expect(screen.queryByText('Ahmed Hassan')).toBeNull();
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(screen.getByText('Transfer')).toBeTruthy();
    expect(screen.getByText('34 hours')).toBeTruthy();
    expect(screen.getByText('Eligible')).toBeTruthy();
  });

  it('explains the reduced allowance of a probation student', async () => {
    getAdvisingStudentSummary.mockResolvedValue(
      summary({
        advisingReason: ['Probation'],
        creditHourAllowance: { hours: 26, standardHours: 34, onProbation: true, canReceiveIncrease: false },
      }),
    );
    renderAt('/advising-summary/s1');
    expect(await screen.findByText(/26 hours \(probation: reduced from 34, no increase allowed\)/)).toBeTruthy();
  });

  it('says when a semester has no defined allowance and when there are no reasons', async () => {
    getAdvisingStudentSummary.mockResolvedValue(
      summary({
        advisingReason: [],
        creditHourAllowance: { hours: null, standardHours: null, onProbation: false, canReceiveIncrease: true },
      }),
    );
    renderAt('/advising-summary/s1');
    expect(await screen.findByText('Not defined for this semester')).toBeTruthy();
    expect(screen.getByText('None')).toBeTruthy();
  });

  it('explains why a student is eligible, including the failed courses that are allowed', async () => {
    getAdvisingStudentSummary.mockResolvedValue(
      summary({ bachelorProject: { eligible: true, reasons: [], failedCourses: ['CSEN 602'] } }),
    );
    renderAt('/advising-summary/s1');
    expect(await screen.findByText('Why this student is eligible for the bachelor project')).toBeTruthy();
    expect(screen.getByText(/1 failed \(CSEN 602\); up to two failed courses are allowed/)).toBeTruthy();
  });

  it('explains an eligible student with no failed courses', async () => {
    getAdvisingStudentSummary.mockResolvedValue(
      summary({ bachelorProject: { eligible: true, reasons: [], failedCourses: [] } }),
    );
    renderAt('/advising-summary/s1');
    expect(await screen.findByText('All courses of semesters 1 to 6 are passed.')).toBeTruthy();
  });

  it('lists why a student is not eligible for the bachelor project', async () => {
    getAdvisingStudentSummary.mockResolvedValue(
      summary({
        bachelorProject: { eligible: false, reasons: ['English courses not passed: RPW 401'] },
      }),
    );
    renderAt('/advising-summary/s1');
    expect(await screen.findByText('Not eligible')).toBeTruthy();
    expect(screen.getByText('English courses not passed: RPW 401')).toBeTruthy();
  });

  it('shows an error with a retry that loads the summary again', async () => {
    getAdvisingStudentSummary
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(summary());
    renderAt('/advising-summary/s1');
    expect(await screen.findByText('Network error')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText('Ahmed Hassan')).toBeTruthy());
    expect(getAdvisingStudentSummary).toHaveBeenCalledTimes(2);
  });
});
