import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CreateDraftPage from '../src/pages/advisingSchedules/CreateDraftPage';
import { NotifyProvider } from '../src/ui';
import { getDraftSetup } from '../src/api/advisingSchedules';

// REQ-062: find an advising student and see their draft; REQ-082: a reopened draft is labelled as such.
vi.mock('../src/hooks/useAuth', () => ({ default: () => ({ user: { role: 'coordinator' } }) }));
vi.mock('../src/api/advisingSchedules', () => ({ getDraftSetup: vi.fn(), createDraft: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const setup = (schedule) => ({
  student: { studentId: '64-10001', fullName: 'Ahmed Hassan', email: 'ahmed@guc.edu.eg' },
  term: {
    id: 't1',
    season: 'Winter',
    academicYear: '2026/2027',
    advisingDeadline: '2026-10-15T21:59:59Z',
  },
  isOpen: false,
  preferences: null,
  disclaimer: 'Preferences are not guaranteed.',
  schedule,
});
const saved = (overrides) => ({
  id: 's1',
  status: 'draft',
  reopened: false,
  entryCount: 5,
  createdAt: '2026-10-07T01:09:00Z',
  ...overrides,
});

async function find() {
  render(
    <NotifyProvider>
      <MemoryRouter>
        <CreateDraftPage />
      </MemoryRouter>
    </NotifyProvider>,
  );
  fireEvent.change(screen.getByLabelText(/Student ID/), { target: { value: '64-10001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find student' }));
  await screen.findByText('Ahmed Hassan');
}

beforeEach(() => vi.clearAllMocks());

describe('REQ-062/082 create-draft page: the existing schedule', () => {
  it('labels a reopened draft "Reopened draft"', async () => {
    getDraftSetup.mockResolvedValue(setup(saved({ reopened: true })));
    await find();
    expect(screen.getByText('Reopened draft')).toBeTruthy();
    expect(screen.queryByText('Draft', { exact: true })).toBeNull();
    expect(screen.getByText(/5 assigned slots/)).toBeTruthy();
  });

  it('labels an ordinary draft "Draft"', async () => {
    getDraftSetup.mockResolvedValue(setup(saved()));
    await find();
    expect(screen.getByText('Draft', { exact: true })).toBeTruthy();
    expect(screen.queryByText('Reopened draft')).toBeNull();
  });

  it('labels a processed schedule "Processed"', async () => {
    getDraftSetup.mockResolvedValue(setup(saved({ status: 'processed' })));
    await find();
    expect(screen.getByText('Processed')).toBeTruthy();
  });
});
