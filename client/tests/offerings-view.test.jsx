import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import ViewOfferingsPage from '../src/pages/ViewOfferingsPage';
import OfferingDetailsPage from '../src/pages/offerings/OfferingDetailsPage';
import { NotifyProvider } from '../src/ui';
import { getTerms } from '../src/api/terms';
import { deleteOffering, getOffering, listOfferings } from '../src/api/offerings';

// The offerings list (term and page in the URL) and one offering on its own page (/offerings/view/:id).
vi.mock('../src/api/terms', () => ({ getTerms: vi.fn() }));
vi.mock('../src/api/offerings', () => ({
  getOffering: vi.fn(),
  listOfferings: vi.fn(),
  deleteOffering: vi.fn(),
  deleteSlot: vi.fn(),
  setPublication: vi.fn(),
  updateOffering: vi.fn(),
  updateSlot: vi.fn(),
  addSlot: vi.fn(),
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
    majors: ['CSEN'],
    recommendedSemesters: [{ major: 'CSEN', semester: 1 }],
    offeringSeasons: ['Winter'],
    prerequisites: ['MATH 101'],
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
  return { offerings: records, meta: { page, limit: 10, total: records.length, pages } };
}

// Allow deterministic resolution of an obsolete asynchronous response.
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const notFound = () =>
  new AxiosError('Not found', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 404,
    data: { message: 'Course offering not found' },
  });

// The current URL, and a stand-in for the layout's Back button (which goes to /offerings/view, without the query).
function Location() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="location">{`${location.pathname}${location.search}`}</output>
      <button type="button" onClick={() => navigate('/offerings/view')}>
        Layout back
      </button>
    </>
  );
}

// Both pages inside the router and the shared notifications, as in the app.
const renderAt = (path = '/offerings/view') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/offerings/view" element={<ViewOfferingsPage />} />
          <Route path="/offerings/view/:id" element={<OfferingDetailsPage />} />
          <Route path="/offerings" element={<p>Create offering page</p>} />
        </Routes>
        <Location />
      </MemoryRouter>
    </NotifyProvider>,
  );
const location = () => screen.getByLabelText('location').textContent;

beforeEach(() => {
  vi.resetAllMocks();
  window.sessionStorage.clear();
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

it('lists the selected term and opens an offering on its own page with every detail and slot', async () => {
  renderAt();
  await screen.findByRole('option', { name: '2026/2027 — Winter' });
  expect(listOfferings).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox')).toBeNull();
  await selectTerm();
  expect(await screen.findByText('Instructor One, Instructor Two')).toBeTruthy();
  expect(listOfferings).toHaveBeenCalledWith({ term: 'winter', page: 1, limit: 10, search: '' });
  expect(location()).toBe('/offerings/view?term=winter');

  fireEvent.click(screen.getByRole('button', { name: 'View details for CSEN 102' }));
  const details = await screen.findByRole('region', { name: /Offering details:/ });
  expect(location()).toBe('/offerings/view/offering');
  expect(getOffering).toHaveBeenCalledWith('offering');
  expect(within(details).getByRole('heading', { name: 'CSEN 102 Computer Science' })).toBeTruthy();
  expect(within(details).getByText('CS / semester 1, DMET / semester 3')).toBeTruthy();
  expect(within(details).getByText(/cannot be scheduled/)).toBeTruthy();
  const rows = within(details).getAllByRole('row');
  expect(rows).toHaveLength(4);
  offering.slots.forEach((slot, index) => {
    const values = within(rows[index + 1])
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(values).toEqual([
      slot.type,
      String(slot.groupNumber),
      slot.day,
      slot.startTime,
      slot.endTime,
      slot.room,
      '30',
      String(slot.assignedCount),
      String(slot.remainingCapacity),
      'EditDelete',
    ]);
  });
});

it('opens an offering by clicking its row too', async () => {
  renderAt('/offerings/view?term=winter');
  fireEvent.click(await screen.findByText('Computer Science'));
  expect(await screen.findByRole('region', { name: /Offering details:/ })).toBeTruthy();
});

it('shows the same term and page again after Back from an offering', async () => {
  renderAt('/offerings/view?term=spring&page=2');
  await screen.findByText('Instructor One, Instructor Two');
  expect(listOfferings).toHaveBeenLastCalledWith({ term: 'spring', page: 2, limit: 10, search: '' });
  fireEvent.click(screen.getByRole('button', { name: 'View details for CSEN 102' }));
  await screen.findByRole('region', { name: /Offering details:/ });

  fireEvent.click(screen.getByRole('button', { name: 'Layout back' }));
  await waitFor(() => expect(location()).toBe('/offerings/view?term=spring&page=2'));
  expect(await screen.findByText('Instructor One, Instructor Two')).toBeTruthy();
});

it('handles no stored academic terms without a manual ID fallback', async () => {
  getTerms.mockResolvedValue([]);
  renderAt();
  await screen.findByText(/No academic terms are available/);
  expect(screen.getByRole('combobox').disabled).toBe(true);
  expect(listOfferings).not.toHaveBeenCalled();
});

it('shows an empty selected term', async () => {
  listOfferings.mockResolvedValue(result([], 1, 0));
  renderAt();
  await selectTerm();
  await screen.findByText('No offerings in this term');
  expect(screen.queryByRole('button', { name: 'Go to next page' })).toBeNull();
});

it('retries a failed term lookup', async () => {
  getTerms.mockRejectedValueOnce(new Error('Term lookup unavailable'));
  renderAt();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await screen.findByRole('option', { name: '2026/2027 — Winter' });
  expect(getTerms).toHaveBeenCalledTimes(2);
});

it('retries a failed offering list', async () => {
  listOfferings.mockRejectedValueOnce(new Error('List unavailable'));
  renderAt();
  await selectTerm();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await screen.findByRole('button', { name: 'View details for CSEN 102' });
  expect(listOfferings).toHaveBeenCalledTimes(2);
});

it('paginates both directions and keeps the page in the URL', async () => {
  listOfferings.mockImplementation(async ({ page }) => result([offering], page, 2));
  renderAt();
  await selectTerm();
  await screen.findByRole('button', { name: 'View details for CSEN 102' });
  expect(screen.getByRole('button', { name: 'Go to previous page' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
  await screen.findByRole('button', { name: 'page 2', current: 'page' });
  expect(listOfferings).toHaveBeenLastCalledWith({ term: 'winter', page: 2, limit: 10, search: '' });
  expect(location()).toBe('/offerings/view?term=winter&page=2');
  expect(screen.getByRole('button', { name: 'Go to next page' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Go to previous page' }));
  await screen.findByRole('button', { name: 'page 1', current: 'page' });
  expect(listOfferings).toHaveBeenLastCalledWith({ term: 'winter', page: 1, limit: 10, search: '' });
});

it('searches the whole term on the server, back on page 1, and keeps the search in the URL', async () => {
  listOfferings.mockImplementation(async ({ page }) => result([offering], page, 2));
  renderAt();
  await selectTerm();
  await screen.findByRole('button', { name: 'View details for CSEN 102' });
  fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
  await screen.findByRole('button', { name: 'page 2', current: 'page' });
  listOfferings.mockResolvedValue(result([], 1, 0));
  fireEvent.change(screen.getByLabelText('Search courses'), { target: { value: ' CSEN 9 ' } });
  await waitFor(() =>
    expect(listOfferings).toHaveBeenLastCalledWith({ term: 'winter', page: 1, limit: 10, search: 'CSEN 9' }),
  );
  expect(await screen.findByText('No matching offerings')).toBeTruthy();
  expect(location()).toBe('/offerings/view?term=winter&q=+CSEN+9+');
});

it('ignores stale list responses after switching terms', async () => {
  const stale = deferred();
  listOfferings.mockReturnValueOnce(stale.promise).mockResolvedValue(result([], 1, 0));
  renderAt();
  await selectTerm();
  await selectTerm('spring');
  await screen.findByText('No offerings in this term');
  await act(async () => {
    stale.resolve(result());
  });
  expect(screen.queryByRole('button', { name: 'View details for CSEN 102' })).toBeNull();
});

it('refreshes the list, and clearing the term empties it', async () => {
  renderAt();
  await selectTerm();
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(listOfferings).toHaveBeenCalledTimes(2));
  await selectTerm('');
  expect(await screen.findByText('Choose an academic term')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'View details for CSEN 102' })).toBeNull();
});

it('opens the create page from the header', async () => {
  renderAt();
  fireEvent.click(await screen.findByRole('button', { name: 'Create offering' }));
  expect(await screen.findByText('Create offering page')).toBeTruthy();
});

it('says when an offering does not exist, with a way back to the list', async () => {
  getOffering.mockRejectedValue(notFound());
  renderAt('/offerings/view/missing');
  expect(await screen.findByRole('heading', { name: 'Offering not found' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Go to course offerings' }));
  expect(await screen.findByRole('combobox', { name: 'Academic term' })).toBeTruthy();
});

it('retries an offering that failed to load', async () => {
  getOffering.mockRejectedValueOnce(new Error('Detail unavailable'));
  renderAt('/offerings/view/offering');
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('region', { name: /Offering details:/ })).toBeTruthy();
  expect(getOffering).toHaveBeenCalledTimes(2);
});

it('returns to the same list after deleting the offering', async () => {
  deleteOffering.mockResolvedValue('offering');
  renderAt('/offerings/view?term=winter');
  fireEvent.click(await screen.findByRole('button', { name: 'View details for CSEN 102' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete offering' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete this offering?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

  expect(await screen.findByText('CSEN 102 Computer Science was deleted.')).toBeTruthy();
  await waitFor(() => expect(location()).toBe('/offerings/view?term=winter'));
  expect(deleteOffering).toHaveBeenCalledWith('offering');
});
