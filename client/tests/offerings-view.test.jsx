import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ViewOfferingsPage from '../src/pages/ViewOfferingsPage';
import { NotifyProvider } from '../src/ui';
import { getTerms } from '../src/api/terms';
import { getOffering, listOfferings } from '../src/api/offerings';

// Keep HTTP boundaries isolated while exercising actual UI interactions.
vi.mock('../src/api/terms', () => ({ getTerms: vi.fn() }));
vi.mock('../src/api/offerings', () => ({
  getOffering: vi.fn(),
  listOfferings: vi.fn(),
  addSlot: vi.fn(),
  deleteOffering: vi.fn(),
  deleteSlot: vi.fn(),
  setPublication: vi.fn(),
  updateOffering: vi.fn(),
  updateSlot: vi.fn(),
}));

const terms = [
  { _id: 'winter', academicYear: '2026/2027', season: 'Winter' },
  { _id: 'spring', academicYear: '2026/2027', season: 'Spring' },
];
const offering = {
  _id: 'offering',
  term: terms[0],
  isPublished: false,
  course: {
    code: 'CSEN 102',
    name: 'Computer Science',
    creditHours: 3,
    type: 'core',
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
  },
  instructors: ['Instructor One', 'Instructor Two'],
  eligibleGroups: [
    { major: 'CS', semester: 1 },
    { major: 'DMET', semester: 3 },
  ],
  // Every group must retain all required persisted fields and its server-calculated seats.
  slots: ['lecture', 'tutorial', 'lab'].map((type, index) => ({
    _id: type,
    type,
    groupNumber: index + 1,
    day: 'Saturday',
    startTime: '08:00',
    endTime: '10:00',
    room: `C${index + 1}`,
    maxCapacity: 30,
    assignedCount: index + 1,
    remainingCapacity: 29 - index,
  })),
};

// Build the API's paginated envelope without implicitly filtering publication state.
function result(records = [offering], page = 1, pages = 1) {
  return { offerings: records, meta: { page, limit: 10, total: records.length * pages, pages } };
}

// Allow deterministic resolution of an obsolete asynchronous response.
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  window.scrollTo = vi.fn();
  getTerms.mockResolvedValue(terms);
  listOfferings.mockResolvedValue(result());
  getOffering.mockResolvedValue(offering);
});

function renderPage() {
  return render(
    <MemoryRouter>
      <NotifyProvider>
        <ViewOfferingsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );
}

// Select a stored term through the real MUI select popup.
async function selectTerm(season = 'Winter') {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Academic term' }));
  fireEvent.click(screen.getByRole('option', { name: `2026/2027 — ${season}` }));
}

// Open the offering through its keyboard-reachable View button.
async function selectOffering() {
  fireEvent.click(await screen.findByRole('button', { name: 'View details for CSEN 102' }));
}

const detailsHeading = () => screen.queryByRole('heading', { name: 'CSEN 102 — Computer Science' });

it('selects a stored term and renders every detail and slot from fresh server data', async () => {
  renderPage();
  await screen.findByRole('combobox', { name: 'Academic term' });
  expect(listOfferings).not.toHaveBeenCalled();
  await selectTerm();
  await selectOffering();
  await waitFor(() => expect(detailsHeading()).not.toBeNull());
  expect(listOfferings).toHaveBeenCalledWith({ term: 'winter', page: 1, search: '' });
  expect(getOffering).toHaveBeenCalledWith('offering');
  expect(screen.getByText('Instructor One, Instructor Two')).toBeTruthy();
  expect(screen.getByText('CS / semester 1, DMET / semester 3')).toBeTruthy();
  expect(screen.getByText(/cannot be scheduled/)).toBeTruthy();
  const table = screen.getByRole('table', { name: 'Offering teaching groups' });
  const rows = within(table).getAllByRole('row');
  expect(rows).toHaveLength(4);
  offering.slots.forEach((slot, index) => {
    const values = within(rows[index + 1])
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(values).toEqual([
      slot.type,
      String(slot.groupNumber),
      slot.day,
      `${slot.startTime}–${slot.endTime}`,
      slot.room,
      '30',
      String(slot.assignedCount),
      String(slot.remainingCapacity),
      'EditDelete',
    ]);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Back to offerings' }));
  expect(await screen.findByRole('button', { name: 'View details for CSEN 102' })).toBeTruthy();
});

it('opens an offering by clicking its row too', async () => {
  renderPage();
  await selectTerm();
  fireEvent.click(await screen.findByText('Instructor One, Instructor Two'));
  await waitFor(() => expect(detailsHeading()).not.toBeNull());
  expect(getOffering).toHaveBeenCalledTimes(1);
});

// Empty lookup results must never ask the administrator to enter an identifier.
it('handles no stored academic terms without a manual ID fallback', async () => {
  getTerms.mockResolvedValue([]);
  renderPage();
  await screen.findByText('No academic terms available');
  expect(screen.queryByRole('combobox', { name: 'Academic term' })).toBeNull();
  expect(listOfferings).not.toHaveBeenCalled();
});

// An existing term with no offerings is a successful empty state.
it('shows an empty selected term', async () => {
  listOfferings.mockResolvedValue(result([], 1, 0));
  renderPage();
  await selectTerm();
  await screen.findByText('No course offerings in this term');
});

it('retries failed term lookup', async () => {
  getTerms.mockRejectedValueOnce(new Error('Term lookup unavailable'));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await screen.findByRole('combobox', { name: 'Academic term' });
  expect(getTerms).toHaveBeenCalledTimes(2);
});

it('retries failed offering list', async () => {
  listOfferings.mockRejectedValueOnce(new Error('List unavailable'));
  renderPage();
  await selectTerm();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await screen.findByRole('button', { name: 'View details for CSEN 102' });
  expect(listOfferings).toHaveBeenCalledTimes(2);
});

it('retries failed details', async () => {
  getOffering.mockRejectedValueOnce(new Error('Detail unavailable'));
  renderPage();
  await selectTerm();
  await selectOffering();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(detailsHeading()).not.toBeNull());
  expect(getOffering).toHaveBeenCalledTimes(2);
});

it('paginates through the server', async () => {
  listOfferings.mockResolvedValue(result([offering], 1, 2));
  renderPage();
  await selectTerm();
  fireEvent.click(await screen.findByRole('button', { name: 'Go to page 2' }));
  await waitFor(() =>
    expect(listOfferings).toHaveBeenLastCalledWith({ term: 'winter', page: 2, search: '' }),
  );
});

// Search runs on the server over the whole term, and starts again from page 1.
it('searches the whole term on the server and keeps pagination', async () => {
  listOfferings.mockResolvedValue(result([offering], 1, 3));
  renderPage();
  await selectTerm();
  fireEvent.click(await screen.findByRole('button', { name: 'Go to page 2' }));
  await waitFor(() => expect(listOfferings).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
  fireEvent.change(screen.getByRole('textbox', { name: 'Search courses' }), {
    target: { value: '  csen 1 ' },
  });
  await waitFor(() =>
    expect(listOfferings).toHaveBeenLastCalledWith({ term: 'winter', page: 1, search: 'csen 1' }),
  );
  expect(await screen.findByRole('button', { name: 'Go to page 3' })).toBeTruthy();
});

it('shows a no-match message when the search finds nothing', async () => {
  renderPage();
  await selectTerm();
  await screen.findByRole('button', { name: 'View details for CSEN 102' });
  listOfferings.mockResolvedValue(result([], 1, 0));
  fireEvent.change(screen.getByRole('textbox', { name: 'Search courses' }), {
    target: { value: 'zzz' },
  });
  expect(await screen.findByText('No matching course offerings')).toBeTruthy();
});

// A slower previous term response cannot overwrite the selected term.
it('ignores stale list responses after switching terms', async () => {
  const stale = deferred();
  listOfferings.mockReturnValueOnce(stale.promise).mockResolvedValue(result([], 1, 0));
  renderPage();
  await selectTerm();
  await selectTerm('Spring');
  await screen.findByText('No course offerings in this term');
  await act(async () => {
    stale.resolve(result());
  });
  expect(screen.queryByRole('button', { name: 'View details for CSEN 102' })).toBeNull();
});

// A slow detail reply for an offering the user already left must not reopen it.
it('ignores a stale detail after going back to the list', async () => {
  const stale = deferred();
  getOffering.mockReturnValueOnce(stale.promise);
  renderPage();
  await selectTerm();
  await selectOffering();
  fireEvent.click(screen.getByRole('button', { name: 'Back to offerings' }));
  await act(async () => {
    stale.resolve(offering);
  });
  expect(detailsHeading()).toBeNull();
  expect(screen.getByRole('button', { name: 'View details for CSEN 102' })).toBeTruthy();
});
