import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ViewOfferingsPage from '../src/pages/ViewOfferingsPage';
import { getTerms } from '../src/api/terms';
import { getOffering, listOfferings } from '../src/api/offerings';
import http from '../src/api/http';

// Keep HTTP boundaries isolated while exercising actual UI interactions.
vi.mock('../src/api/terms', () => ({ getTerms: vi.fn() }));
// Supply current server envelopes to the real reader component.
vi.mock('../src/api/offerings', () => ({ getOffering: vi.fn(), listOfferings: vi.fn() }));

const terms = [
  { _id: 'winter', academicYear: '2026/2027', season: 'Winter' },
  { _id: 'spring', academicYear: '2026/2027', season: 'Spring' },
];
const offering = {
  _id: 'offering', term: terms[0], isPublished: false,
  course: { code: 'CSEN 102', name: 'Computer Science', creditHours: 3, type: 'core',
    lectureHours: 2, tutorialHours: 2, labHours: 2, majors: ['CSEN'],
    recommendedSemesters: [{ major: 'CSEN', semester: 1 }], offeringSeasons: ['Winter'],
    prerequisites: ['MATH 101'] },
  instructors: ['Instructor One', 'Instructor Two'],
  eligibleGroups: [{ major: 'CS', semester: 1 }, { major: 'DMET', semester: 3 }],
  // Every group must retain all required persisted fields and its server-calculated seats.
  slots: ['lecture', 'tutorial', 'lab'].map((type, index) => ({
    _id: type, type, groupNumber: index + 1, day: 'Saturday', startTime: '08:00',
    endTime: '10:00', room: `C${index + 1}`, maxCapacity: 30,
    assignedCount: index + 1, remainingCapacity: 29 - index,
  })),
};

// Build the API's paginated envelope without implicitly filtering publication state.
function result(records = [offering], page = 1, pages = 1) {
  return { offerings: records, meta: { page, limit: 10, total: records.length, pages } };
}

// Allow deterministic resolution of an obsolete asynchronous response.
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

// Reset all network responses before an independent scenario.
beforeEach(() => {
  vi.resetAllMocks();
  getTerms.mockResolvedValue(terms);
  listOfferings.mockResolvedValue(result());
  getOffering.mockResolvedValue(offering);
});

// Select a stored term through the actual native dropdown.
async function selectTerm(value = 'winter') {
  const control = await screen.findByRole('combobox', { name: 'Academic term' });
  await waitFor(() => expect(control.disabled).toBe(false));
  fireEvent.change(control, { target: { value } });
}

// Select the actual offering action rendered after the list request completes.
async function selectOffering() {
  fireEvent.click(await screen.findByRole('button', { name: 'View details for CSEN 102' }));
}

// Confirm human-readable references and every required group field.
it('selects a stored term and renders every detail and slot from fresh server data', async () => {
  render(<ViewOfferingsPage />);
  await screen.findByRole('option', { name: '2026/2027 — Winter' });
  expect(listOfferings).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox')).toBeNull();
  await selectTerm();
  await selectOffering();
  const details = await screen.findByRole('region', { name: /Offering details:/ });
  expect(listOfferings).toHaveBeenCalledWith({ term: 'winter', page: 1, limit: 10 });
  expect(getOffering).toHaveBeenCalledWith('offering');
  expect(within(details).getByText('Instructor One, Instructor Two')).toBeTruthy();
  expect(within(details).getByText('CS / semester 1, DMET / semester 3')).toBeTruthy();
  expect(within(details).getByText(/cannot be scheduled/)).toBeTruthy();
  const rows = within(details).getAllByRole('row');
  expect(rows).toHaveLength(4);
  offering.slots.forEach((slot, index) => {
    const values = within(rows[index + 1]).getAllByRole('cell').map((cell) => cell.textContent);
    expect(values).toEqual([slot.type, String(slot.groupNumber), slot.day, slot.startTime,
      slot.endTime, slot.room, '30', String(slot.assignedCount), String(slot.remainingCapacity), 'EditDelete']);
  });
});

// Empty lookup results must never ask the administrator to enter an identifier.
it('handles no stored academic terms without a manual ID fallback', async () => {
  getTerms.mockResolvedValue([]);
  render(<ViewOfferingsPage />);
  await screen.findByText('No academic terms are available.');
  expect(screen.getByRole('combobox').disabled).toBe(true);
  expect(listOfferings).not.toHaveBeenCalled();
});

// An existing term with no offerings is a successful empty state.
it('shows an empty selected term', async () => {
  listOfferings.mockResolvedValue(result([], 1, 0));
  render(<ViewOfferingsPage />);
  await selectTerm();
  await screen.findByText('No course offerings found in this academic term.');
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
});

// Lookup failure remains recoverable without losing the reference-selection workflow.
it('retries failed term lookup', async () => {
  getTerms.mockRejectedValueOnce(new Error('Term lookup unavailable'));
  render(<ViewOfferingsPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry terms' }));
  await screen.findByRole('option', { name: '2026/2027 — Winter' });
  expect(getTerms).toHaveBeenCalledTimes(2);
});

// List failure should be distinct from an empty successful term.
it('retries failed offering list', async () => {
  listOfferings.mockRejectedValueOnce(new Error('List unavailable'));
  render(<ViewOfferingsPage />);
  await selectTerm();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry offerings' }));
  await screen.findByRole('button', { name: 'View details for CSEN 102' });
  expect(listOfferings).toHaveBeenCalledTimes(2);
});

// Detail failure retains the selection and re-fetches fresh data.
it('retries failed details and reselects the same offering freshly', async () => {
  getOffering.mockRejectedValueOnce(new Error('Detail unavailable'));
  render(<ViewOfferingsPage />);
  await selectTerm();
  await selectOffering();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry details' }));
  await screen.findByRole('region', { name: /Offering details:/ });
  await selectOffering();
  await screen.findByRole('region', { name: /Offering details:/ });
  expect(getOffering).toHaveBeenCalledTimes(3);
});

// Every page is reachable and selection must be cleared when list context changes.
it('paginates both directions and clears obsolete details', async () => {
  listOfferings.mockResolvedValue(result([offering], 1, 2));
  render(<ViewOfferingsPage />);
  await selectTerm();
  await selectOffering();
  await screen.findByRole('region', { name: /Offering details:/ });
  expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText('Page 2 of 2');
  expect(listOfferings).toHaveBeenLastCalledWith({ term: 'winter', page: 2, limit: 10 });
  expect(screen.queryByRole('region', { name: /Offering details:/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await screen.findByText('Page 1 of 2');
});

// A slower previous term response cannot overwrite the selected term.
it('ignores stale list responses after switching terms', async () => {
  const stale = deferred();
  listOfferings.mockReturnValueOnce(stale.promise).mockResolvedValue(result([], 1, 0));
  render(<ViewOfferingsPage />);
  await selectTerm();
  await selectTerm('spring');
  await screen.findByText('No course offerings found in this academic term.');
  await act(async () => { stale.resolve(result()); });
  expect(screen.queryByRole('button', { name: 'View details for CSEN 102' })).toBeNull();
});

// A delayed detail cannot leak into a different term's display.
it('ignores stale detail after changing terms', async () => {
  const stale = deferred();
  getOffering.mockReturnValue(stale.promise);
  render(<ViewOfferingsPage />);
  await selectTerm();
  await selectOffering();
  await selectTerm('spring');
  await act(async () => { stale.resolve(offering); });
  expect(screen.queryByRole('region', { name: /Offering details:/ })).toBeNull();
});

// A stale or inconsistent detail response fails closed against the chosen term.
it('rejects details belonging to another term', async () => {
  getOffering.mockResolvedValue({ ...offering, term: terms[1] });
  render(<ViewOfferingsPage />);
  await selectTerm();
  await selectOffering();
  await screen.findByText(/no longer in the selected academic term/);
  expect(screen.queryByRole('region', { name: /Offering details:/ })).toBeNull();
});

// Clearing the selector removes all old list and detail state.
it('clears selection and refreshes the current list', async () => {
  render(<ViewOfferingsPage />);
  await selectTerm();
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh offerings' }));
  await waitFor(() => expect(listOfferings).toHaveBeenCalledTimes(2));
  await selectTerm('');
  expect(screen.queryByRole('region', { name: 'Course offerings' })).toBeNull();
});
