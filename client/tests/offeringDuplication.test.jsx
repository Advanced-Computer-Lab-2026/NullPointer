import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import DuplicateOfferingsPage from '../src/pages/offerings/DuplicateOfferingsPage';
import { NotifyProvider } from '../src/ui';
import { getTerms } from '../src/api/terms';
import { duplicateOfferings } from '../src/api/offeringDuplication';

// REQ-024: the Duplicate offerings page. The server rules are tested in server/tests/offering-duplication.test.js.

vi.mock('../src/api/terms', () => ({ getTerms: vi.fn() }));
vi.mock('../src/api/offeringDuplication', () => ({ duplicateOfferings: vi.fn() }));

const terms = [
  { _id: 'winter', academicYear: '2026/2027', season: 'Winter', termStart: '2026-09-26T00:00:00.000Z' },
  { _id: 'spring', academicYear: '2026/2027', season: 'Spring', termStart: '2027-02-06T00:00:00.000Z' },
  { _id: 'summer', academicYear: '2026/2027', season: 'Summer', termStart: '2027-07-01T00:00:00.000Z' },
];

const result = {
  created: [{ _id: 'o1', course: { id: 'c1', code: 'CSEN 102', name: 'Intro' }, instructors: ['Dr Smith'], slots: [{}, {}] }],
  skipped: [{ course: { id: 'c2', code: 'MATH 103', name: 'Maths' }, reason: 'already_exists_in_target' }],
  conflicts: [{
    course: { id: 'c1', code: 'CSEN 102', name: 'Intro' }, offeringId: 'o1', type: 'room',
    againstCourse: { id: 'c3', code: 'PHYS 101', name: 'Physics' }, room: 'H1',
    day: 'Sunday', startTime: '09:00', endTime: '11:00',
  }],
  summary: { copied: 1, skipped: 1, conflicts: 1 },
};

beforeEach(() => {
  vi.resetAllMocks();
  getTerms.mockResolvedValue(terms);
});

const renderPage = () => render(
  <MemoryRouter>
    <NotifyProvider>
      <DuplicateOfferingsPage />
    </NotifyProvider>
  </MemoryRouter>,
);

// Opens a MUI select by its label and clicks one option.
async function choose(label, option) {
  fireEvent.mouseDown(screen.getByLabelText(new RegExp(label)));
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

const optionNames = () => screen.getAllByRole('option').map((item) => item.textContent);

describe('DuplicateOfferingsPage (REQ-024)', () => {
  it('shows a retryable error when the terms cannot be loaded', async () => {
    getTerms.mockRejectedValueOnce(new Error('offline'));
    renderPage();
    expect(await screen.findByText('Could not load academic terms')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByLabelText(/Source academic term/)).toBeTruthy();
  });

  it('shows an empty state when there are no terms', async () => {
    getTerms.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No academic terms available')).toBeTruthy();
  });

  it('asks for both terms before opening the confirmation', async () => {
    renderPage();
    await screen.findByLabelText(/Source academic term/);
    fireEvent.click(screen.getByRole('button', { name: 'Copy offerings as drafts' }));
    expect(await screen.findByText('Choose the term to copy from.')).toBeTruthy();
    expect(screen.getByText('Choose the target term.')).toBeTruthy();
    expect(screen.queryByText('Copy offerings as drafts?')).toBeNull();
  });

  it('only offers a source earlier than the target and a target later than the source', async () => {
    renderPage();
    await screen.findByLabelText(/Source academic term/);
    await choose('Target academic term', '2026/2027 Spring');
    fireEvent.mouseDown(screen.getByLabelText(/Source academic term/));
    await screen.findAllByRole('option');
    expect(optionNames()).toEqual(['2026/2027 Winter']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  });

  it('confirms, copies once, and shows the summary, skipped and conflict rows', async () => {
    duplicateOfferings.mockResolvedValue(result);
    renderPage();
    await screen.findByLabelText(/Source academic term/);
    await choose('Source academic term', '2026/2027 Winter');
    await choose('Target academic term', '2026/2027 Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Copy offerings as drafts' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/will be copied into 2026\/2027 Spring as unpublished drafts/)).toBeTruthy();
    expect(duplicateOfferings).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy offerings' }));

    expect(await screen.findByText('Copy summary')).toBeTruthy();
    expect(duplicateOfferings).toHaveBeenCalledWith({ sourceTermId: 'winter', targetTermId: 'spring' });
    expect(screen.getAllByText('CSEN 102', { selector: 'td' }).length).toBe(2);
    expect(screen.getByText('Already exists in the target term')).toBeTruthy();
    expect(screen.getByText(/Room H1 clashes with PHYS 101 on Sunday, 09:00–11:00/)).toBeTruthy();
  });

  it('can cancel the confirmation without copying', async () => {
    renderPage();
    await screen.findByLabelText(/Source academic term/);
    await choose('Source academic term', '2026/2027 Winter');
    await choose('Target academic term', '2026/2027 Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Copy offerings as drafts' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(duplicateOfferings).not.toHaveBeenCalled();
  });

  it('shows the server message inside the form when the copy fails', async () => {
    duplicateOfferings.mockRejectedValue(new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 409,
      data: { success: false, message: 'The target term changed while copying. Nothing was copied; try again.' },
    }));
    renderPage();
    await screen.findByLabelText(/Source academic term/);
    await choose('Source academic term', '2026/2027 Winter');
    await choose('Target academic term', '2026/2027 Spring');
    fireEvent.click(screen.getByRole('button', { name: 'Copy offerings as drafts' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Copy offerings' }));
    expect(await screen.findByText('Could not copy offerings')).toBeTruthy();
    expect(screen.getAllByText(/Nothing was copied/).length).toBeGreaterThan(0);
  });
});
