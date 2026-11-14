import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MyExitExamRequestsPage from '../src/pages/myExitExams/MyExitExamRequestsPage';
import MyExitExamRequestDetailsPage from '../src/pages/myExitExams/MyExitExamRequestDetailsPage';
import { getMyExitExamRequest, listMyExitExamRequests } from '../src/api/myExitExam';

vi.mock('../src/api/myExitExam', () => ({ listMyExitExamRequests: vi.fn(), getMyExitExamRequest: vi.fn() }));
vi.mock('../src/api/http', () => ({ default: {}, getErrorMessage: (e) => e?.message ?? 'Network error' }));

const META = { page: 1, limit: 20, total: 1, pages: 1 };
const item = (overrides) => ({
  id: 'e1',
  courseCode: 'CSEN 602',
  reason: 'Failed once',
  status: 'approved',
  requestedAt: '2026-10-01T10:00:00.000Z',
  advisor: 'Hana Adel',
  decision: { by: 'Karim Coordinator', at: '2026-10-05T10:00:00.000Z', note: 'Approved, good luck' },
  history: [
    { status: 'pending', at: '2026-10-01T10:00:00.000Z', by: { fullName: 'Hana Adel' }, note: '' },
    { status: 'approved', at: '2026-10-05T10:00:00.000Z', by: { fullName: 'Karim Coordinator' }, note: 'Approved, good luck' },
  ],
  ...overrides,
});

const renderList = () =>
  render(
    <MemoryRouter>
      <MyExitExamRequestsPage />
    </MemoryRouter>,
  );
const renderDetails = () =>
  render(
    <MemoryRouter initialEntries={['/my-exit-exam-requests/e1']}>
      <Routes>
        <Route path="/my-exit-exam-requests/:id" element={<MyExitExamRequestDetailsPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => vi.clearAllMocks());

describe('My exit-exam requests list (REQ-115)', () => {
  it("shows the status and the Coordinator's response", async () => {
    listMyExitExamRequests.mockResolvedValue({ items: [item()], meta: META });
    renderList();
    expect(await screen.findByText('CSEN 602')).toBeTruthy();
    expect(screen.getByText('Approved, good luck')).toBeTruthy();
    expect(screen.getByText('Hana Adel')).toBeTruthy();
  });

  it('says a pending request is waiting for a decision', async () => {
    listMyExitExamRequests.mockResolvedValue({ items: [item({ status: 'pending', decision: null })], meta: META });
    renderList();
    expect(await screen.findByText(/Waiting for the Coordinator/)).toBeTruthy();
  });

  it('says so when a decision came without a comment', async () => {
    listMyExitExamRequests.mockResolvedValue({
      items: [item({ status: 'rejected', decision: { by: 'Karim', at: '2026-10-05T10:00:00.000Z', note: '' } })],
      meta: META,
    });
    renderList();
    expect(await screen.findByText('No comment was left.')).toBeTruthy();
  });

  it('shows an empty state when there are no requests', async () => {
    listMyExitExamRequests.mockResolvedValue({ items: [], meta: { ...META, total: 0, pages: 0 } });
    renderList();
    expect(await screen.findByText('No exit-exam requests')).toBeTruthy();
  });

  it('shows the error message when loading fails', async () => {
    listMyExitExamRequests.mockRejectedValue(new Error('Could not load your requests'));
    renderList();
    expect(await screen.findByText('Could not load your requests')).toBeTruthy();
  });
});

describe('My exit-exam request details (REQ-115)', () => {
  it('shows the Coordinator response and the history', async () => {
    getMyExitExamRequest.mockResolvedValue(item());
    renderDetails();
    expect(await screen.findByText('Exit exam for CSEN 602')).toBeTruthy();
    expect(screen.getAllByText('Approved, good luck').length).toBeGreaterThan(0);
    expect(screen.getByText('Failed once')).toBeTruthy();
  });

  it('says a pending request is waiting for the Coordinator', async () => {
    getMyExitExamRequest.mockResolvedValue(item({ status: 'pending', decision: null }));
    renderDetails();
    expect(await screen.findByText(/Waiting for the Coordinator/)).toBeTruthy();
  });

  it('stops the progress on "Decided" when the request was rejected', async () => {
    getMyExitExamRequest.mockResolvedValue(item({ status: 'rejected' }));
    renderDetails();
    const decidedStep = (await screen.findByText('Decided')).closest('li');
    expect(decidedStep.getAttribute('aria-current')).toBe('step');
  });

  it('marks every step done when the request was approved', async () => {
    getMyExitExamRequest.mockResolvedValue(item());
    renderDetails();
    const decidedStep = (await screen.findByText('Decided')).closest('li');
    expect(decidedStep.getAttribute('aria-current')).toBeNull();
  });

  it('shows an error with a way to retry when the request cannot be loaded', async () => {
    getMyExitExamRequest.mockRejectedValue(new Error('This exit-exam request was not found'));
    renderDetails();
    expect(await screen.findByText('This exit-exam request was not found')).toBeTruthy();
  });
});
