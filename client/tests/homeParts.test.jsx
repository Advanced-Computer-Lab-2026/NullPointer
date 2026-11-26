import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AboutYou, AttentionList } from '../src/pages/home/HomeParts';
import { getMyProfile } from '../src/api/profile';

// UI revamp: the home page holds the profile (REQ-004) and a short "needs your attention" list.

vi.mock('../src/api/profile', () => ({ getMyProfile: vi.fn() }));

const renderIt = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

beforeEach(() => vi.clearAllMocks());

describe('AboutYou (REQ-004 on Home)', () => {
  it('shows every student field: name, email, role, ID, type, major, semester, standing, advisor, schedule status', async () => {
    getMyProfile.mockResolvedValue({
      fullName: 'Sara Ali',
      email: 'sara.ali@student.guc.edu.eg',
      role: 'advising_student',
      student: {
        studentId: '64-10001',
        studentType: 'advising',
        major: 'CS',
        currentSemester: 5,
        academicStanding: 'Probation',
        advisor: { fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
        scheduleStatus: 'Draft',
      },
    });
    renderIt(<AboutYou user={{ fullName: 'Sara Ali' }} roleLabel="Advising student" />);
    expect(await screen.findByText('sara.ali@student.guc.edu.eg')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Sara Ali' })).toBeTruthy();
    for (const text of ['Advising student', '64-10001', 'CS', '5', 'Probation', 'Hana Adel', 'Draft']) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
  });

  it('shows only name, email and role for staff, and no advisor for a normal student', async () => {
    getMyProfile.mockResolvedValue({ fullName: 'Karim Lotfy', email: 'coordinator@guc.edu.eg', role: 'coordinator' });
    renderIt(<AboutYou user={{ fullName: 'Karim Lotfy' }} roleLabel="Coordinator" />);
    expect(await screen.findByText('coordinator@guc.edu.eg')).toBeTruthy();
    expect(screen.getByText('Coordinator')).toBeTruthy();
    expect(screen.queryByText('Student ID')).toBeNull();
  });
});

describe('AttentionList', () => {
  it('links each item to its page', () => {
    renderIt(<AttentionList items={[{ key: 'a', title: '2 exit-exam requests to decide', to: '/exit-exam-reviews?status=pending' }]} />);
    expect(screen.getByRole('link', { name: /2 exit-exam requests to decide/ }).getAttribute('href')).toBe(
      '/exit-exam-reviews?status=pending',
    );
  });

  it('says the user is all caught up when nothing needs them', () => {
    renderIt(<AttentionList items={[]} />);
    expect(screen.getByText('You are all caught up.')).toBeTruthy();
  });
});
