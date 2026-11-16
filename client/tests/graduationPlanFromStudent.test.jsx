import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { getAcademicHistory } from '../src/api/academicHistory';
import {
  getApprovedExitExam,
  getDraftGraduationPlan,
  getPlanTerms,
} from '../src/api/graduationPlans';
import { HISTORY, PLAN_TERMS, SAVED, renderPage, serverError } from './helpers/graduationPlanPage';

// REQ-053: opened from the advising student page (?studentId=64-10001), the plan page skips only the Student ID step.
vi.mock('../src/api/academicHistory', () => ({ getAcademicHistory: vi.fn() }));
vi.mock('../src/api/graduationPlans', () => ({
  createGraduationPlan: vi.fn(),
  updateGraduationPlan: vi.fn(),
  getApprovedExitExam: vi.fn(),
  getRejectedExitExam: vi.fn(),
  getDraftGraduationPlan: vi.fn(),
  getPlanTerms: vi.fn(),
}));
vi.mock('../src/api/graduationPlanDelete', () => ({ deleteGraduationPlan: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  getAcademicHistory.mockResolvedValue(HISTORY);
  getPlanTerms.mockResolvedValue(PLAN_TERMS);
  getApprovedExitExam.mockResolvedValue(null);
  getDraftGraduationPlan.mockResolvedValue(null);
});

describe('Graduation plan page with the student in the URL (REQ-053)', () => {
  it('skips the Student ID step, loads that student and keeps the panel locked until Create plan', async () => {
    renderPage('/graduation-plans/new?studentId=64-10001');
    expect(await screen.findByRole('button', { name: 'Create plan' })).toBeTruthy();
    expect(screen.queryByLabelText(/Student ID/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Go to graduation plan' })).toBeNull();
    expect(getAcademicHistory).toHaveBeenCalledWith('64-10001');
    expect(screen.queryByRole('combobox', { name: 'Term for CSEN 801' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));
    expect(await screen.findByRole('combobox', { name: 'Term for CSEN 801' })).toBeTruthy();
  });

  it('shows the draft actions of an existing draft, read-only', async () => {
    getDraftGraduationPlan.mockResolvedValue(SAVED);
    renderPage('/graduation-plans/new?studentId=64-10001');
    expect(await screen.findByRole('button', { name: 'Update plan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete draft' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Term for CSEN 801' })).toBeNull();
  });

  it('offers a retry when the student cannot be loaded', async () => {
    getAcademicHistory.mockRejectedValueOnce(serverError('Student not found', 404));
    renderPage('/graduation-plans/new?studentId=64-10001');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Create plan' })).toBeTruthy();
    expect(getAcademicHistory).toHaveBeenCalledTimes(2);
  });

  it('still shows the Student ID box without studentId', () => {
    renderPage('/graduation-plans/new');
    expect(screen.getByLabelText(/Student ID/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go to graduation plan' })).toBeTruthy();
    expect(getAcademicHistory).not.toHaveBeenCalled();
  });
});
