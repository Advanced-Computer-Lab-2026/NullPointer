import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TermStandingsSection from '../src/pages/terms/TermStandingsSection';
import { standingsBlockedReason } from '../src/utils/probation';
import { recordTermStandings } from '../src/api/terms';
import http from '../src/api/http';
import { NotifyProvider } from '../src/ui';

// REQ-118: the Administrator records a semester's standings from the term's details on the Terms page.

vi.mock('../src/api/http', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const spring = {
  _id: '64b0000000000000000000a1',
  season: 'Spring',
  academicYear: '2025/2026',
  termStart: '2026-02-08T00:00:00.000Z',
  termEnd: '2026-06-10T00:00:00.000Z',
};
const outcome = {
  term: { id: spring._id, label: 'Spring 2025/2026' },
  recorded: 10,
  onProbation: 3,
  reset: 1,
  alreadyRecorded: 0,
  warned: [{ studentId: '64-1001', email: 'layla@student.guc.edu.eg' }],
  failed: [],
};

const renderSection = (term = spring) =>
  render(
    <NotifyProvider>
      <TermStandingsSection term={term} />
    </NotifyProvider>,
  );
const recordButton = () => screen.getByRole('button', { name: 'Record standings' });

beforeEach(() => {
  vi.clearAllMocks();
  http.post.mockResolvedValue({ data: { success: true, data: outcome } });
});
afterEach(cleanup);

describe('recordTermStandings API wrapper', () => {
  it('posts to /terms/:id/standings and returns the outcome', async () => {
    await expect(recordTermStandings(spring._id)).resolves.toEqual(outcome);
    expect(http.post).toHaveBeenCalledWith(`/terms/${spring._id}/standings`);
  });
});

describe('TermStandingsSection (REQ-118)', () => {
  it('asks for confirmation before recording, and says emails cannot be unsent', async () => {
    renderSection();
    fireEvent.click(recordButton());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Record the standings of Spring 2025/2026?')).toBeTruthy();
    expect(within(dialog).getByText(/Emails cannot be unsent/)).toBeTruthy();
    expect(http.post).not.toHaveBeenCalled();
  });

  it('Cancel closes the dialog and records nothing', async () => {
    renderSection();
    fireEvent.click(recordButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(http.post).not.toHaveBeenCalled();
  });

  it('records, says how many standings and emails, and lists who was emailed', async () => {
    renderSection();
    fireEvent.click(recordButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Record and send' }));

    expect(await screen.findByText('10 standings recorded. 1 warning email sent.')).toBeTruthy();
    expect(http.post).toHaveBeenCalledWith(`/terms/${spring._id}/standings`);
    expect(screen.getByText('64-1001 (layla@student.guc.edu.eg)')).toBeTruthy();
    expect(screen.getByText('Back to good standing').nextElementSibling.textContent).toBe('1');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('warns about emails that could not be sent and how to retry', async () => {
    http.post.mockResolvedValue({
      data: { data: { ...outcome, warned: [], failed: [{ studentId: '64-1001', email: 'layla@student.guc.edu.eg' }] } },
    });
    renderSection();
    fireEvent.click(recordButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Record and send' }));
    expect(await screen.findByText('Some warning emails were not sent')).toBeTruthy();
    expect(screen.getByText(/1 email could not be sent. Record again to retry./)).toBeTruthy();
  });

  it('shows the server message when recording fails, and keeps the dialog open', async () => {
    http.post.mockRejectedValue({ response: { data: { message: 'Term not found' } } });
    renderSection();
    fireEvent.click(recordButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Record and send' }));
    expect(await screen.findByText('Term not found')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('disables the button for a Summer term and says why', () => {
    renderSection({ ...spring, season: 'Summer' });
    expect(recordButton().disabled).toBe(true);
    expect(screen.getByText('Summer is not a semester, so it does not count towards probation.')).toBeTruthy();
  });

  it('disables the button before the semester starts', () => {
    expect(standingsBlockedReason({ ...spring, termStart: '2999-01-01T00:00:00.000Z' })).toBe(
      'You can record the standings once the semester has started.',
    );
    expect(standingsBlockedReason(spring, new Date('2026-06-20'))).toBe('');
  });
});
