import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import OfferingsPage from '../src/pages/OfferingsPage';
import ProtectedRoute from '../src/routes/ProtectedRoute';
import navItems from '../src/layouts/navItems';
import { NotifyProvider } from '../src/ui';
import { createOffering } from '../src/api/offerings';
import { getAllCourses } from '../src/api/courses';
import { getTerms } from '../src/api/terms';
import { buildOfferingPayload, createOfferingDraft, createSlot, getOfferingFieldErrors, getOfferingServerFieldErrors, validateOfferingDraft } from '../src/utils/offerings';

// Isolate this external boundary while preserving actual component behavior.
vi.mock('../src/api/offerings', () => ({ createOffering: vi.fn() }));
// Keep the selector tests at the API boundary while exercising real option rendering.
vi.mock('../src/api/courses', () => ({ getAllCourses: vi.fn() }));
// Keep the selector tests at the API boundary while exercising real option rendering.
vi.mock('../src/api/terms', () => ({ getTerms: vi.fn() }));
// Isolate this external boundary while preserving actual component behavior.
vi.mock('../src/hooks/useAuth', () => ({ default: vi.fn() }));
import useAuth from '../src/hooks/useAuth';
// Reset request and authentication state before each independent scenario.
beforeEach(() => {
  vi.clearAllMocks();
  getAllCourses.mockResolvedValue([{ _id: '64b000000000000000000002', code: 'CSEN 102', name: 'Introduction to Computer Science' }]);
  getTerms.mockResolvedValue([{ _id: '64b000000000000000000001', academicYear: '2026/2027', season: 'Winter' }]);
});
// Create valid form values without adding automatic sample data to the product.
function draft() {
  const data = createOfferingDraft();
  data.course = ' 64b000000000000000000002 ';
  data.term = '64b000000000000000000001'; data.instructors[0].name = ' Instructor ';
  data.eligibleGroups[0] = { ...data.eligibleGroups[0], major: 'CS', semester: '7' };
  data.slots[0] = { ...data.slots[0], groupNumber: '1', day: 'Saturday', room: ' C1 ', startTime: '08:00', endTime: '10:00', maxCapacity: '30' };
  return data;
}
// Render the page inside the providers it needs.
function renderPage() {
  return render(
    <NotifyProvider>
      <OfferingsPage />
    </NotifyProvider>,
  );
}
// Enter a value through the real controlled input event, optionally inside one section.
function enter(label, value, scope = screen) {
  fireEvent.change(scope.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
}
// Choose through MUI's accessible combobox and listbox interaction.
function choose(label, value, scope = screen) {
  fireEvent.mouseDown(scope.getByRole('combobox', { name: new RegExp(label) }));
  fireEvent.click(screen.getByRole('option', { name: value, exact: true }));
}
// The card of teaching slot N, titled by its type: "Lecture entry 1", "Tutorial entry 2", ...
const groupCard = (number) =>
  screen
    .getByRole('heading', { name: new RegExp(`^(Lecture|Tutorial|Lab) entry ${number}$`) })
    .closest('section');
const COURSE = 'CSEN 102 — Introduction to Computer Science';
const TERM = '2026/2027 — Winter';
// Wait until both existing reference APIs have populated the form.
async function waitForLookups() {
  await screen.findByRole('combobox', { name: /Catalogue course/ });
}
// Fill the minimum valid user-visible form using real inputs.
async function fill() {
  await waitForLookups();
  choose('Catalogue course', COURSE);
  choose('Academic term', TERM);
  enter('Instructor 1', 'Instructor');
  choose('Major 1', 'CS');
  enter('Semester 1', '7');
  const group = within(groupCard(1));
  enter('Group number', '1', group);
  choose('Day', 'Saturday', group);
  enter('Room', 'C1', group);
  enter('Start time', '08:00', group);
  enter('End time', '10:00', group);
  enter('Maximum capacity', '30', group);
}
const submitForm = () => fireEvent.click(screen.getByRole('button', { name: 'Create offering' }));

// Group checks at this feature integration boundary.
describe('offering draft contract', () => {
  // Verify the stated behavior with an independent input scenario.
  it('starts blank with one lecture and distinct stable row keys', () => {
    const data = createOfferingDraft(); expect(data.course).toBe(''); expect(data.isPublished).toBe(false);
    expect(data.slots[0].type).toBe('lecture'); expect(data.slots[0].room).toBe('');
    expect(createSlot('lab').key).not.toBe(createSlot('lab').key);
  });
  // Verify the stated behavior with an independent input scenario.
  it('trims catalogue IDs and names, converts numbers, excludes UI keys and owned counts', () => {
    const data = draft(); expect(validateOfferingDraft(data)).toBe('');
    const result = buildOfferingPayload(data);
    expect(result.course).toBe('64b000000000000000000002');
    expect(result.slots[0]).toEqual({ type: 'lecture', groupNumber: 1, day: 'Saturday', room: 'C1', startTime: '08:00', endTime: '10:00', maxCapacity: 30 });
    expect(result.instructors).toEqual(['Instructor']); expect(result.eligibleGroups[0].semester).toBe(7);
  });
  // Target each client validation branch with a minimal invalid mutation.
  it.each(['course', 'term', 'instructor', 'major', 'semester', 'slots', 'type', 'day', 'start', 'end', 'room', 'group', 'capacity'])('rejects invalid %s', (rule) => {
    const data = draft();
    if (rule === 'course') data.course = ' ';
    if (rule === 'term') data.term = 'bad';
    if (rule === 'instructor') data.instructors[0].name = ' ';
    if (rule === 'major') data.eligibleGroups[0].major = 'MET';
    if (rule === 'semester') data.eligibleGroups[0].semester = '13';
    if (rule === 'slots') data.slots = [];
    if (rule === 'type') data.slots.push({ ...data.slots[0], type: 'bad' });
    if (rule === 'day') data.slots[0].day = 'Friday';
    if (rule === 'start') data.slots[0].startTime = '24:00';
    if (rule === 'end') data.slots[0].endTime = '08:00';
    if (rule === 'room') data.slots[0].room = '';
    if (rule === 'group') data.slots[0].groupNumber = '1.5';
    if (rule === 'capacity') data.slots[0].maxCapacity = '0';
    expect(validateOfferingDraft(data)).not.toBe('');
    const paths = { course: 'course', term: 'term', instructor: 'instructors.0', major: 'eligibleGroups.0.major', semester: 'eligibleGroups.0.semester', type: 'slots.1.type', day: 'slots.0.day', start: 'slots.0.startTime', end: 'slots.0.endTime', room: 'slots.0.room', group: 'slots.0.groupNumber', capacity: 'slots.0.maxCapacity' };
    if (paths[rule]) expect(getOfferingFieldErrors(data)[paths[rule]]).toBeTruthy();
    if (rule === 'end') {
      expect(getOfferingServerFieldErrors({ response: { data: { details: [{ path: 'slots[0]', message: 'Slot endTime must be after startTime' }] } } }, data)).toEqual({ 'slots.0.endTime': 'Slot endTime must be after startTime' });
    }
  });
});

// Group checks at this feature integration boundary.
describe('real offering DOM interaction with mocked HTTP boundary', () => {
  it('adds/removes instructors, groups and all slot types while preserving row values', { timeout: 20000 }, async () => {
    renderPage();
    await waitForLookups();
    choose('Catalogue course', COURSE);
    for (const name of ['Add instructor', 'Add eligible group', 'Add tutorial', 'Add lab', 'Add lecture'])
      fireEvent.click(screen.getByRole('button', { name, exact: true }));
    enter('Instructor 1', 'First instructor');
    enter('Instructor 2', 'Second instructor');
    expect(screen.getByLabelText(/Instructor 1/).value).toBe('First instructor');
    expect(screen.getByRole('heading', { name: 'Lecture entry 4' })).toBeTruthy();
    submitForm();
    expect(within(groupCard(2)).getByLabelText(/Room/).getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Remove instructor 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove eligible group 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove tutorial entry 2' }));
    expect(screen.queryByLabelText(/Instructor 2/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Lecture entry 4' })).toBeNull();
    expect(screen.getByRole('combobox', { name: /Catalogue course/ }).textContent).toContain(COURSE);
    expect(screen.getByRole('button', { name: 'Remove instructor 1' }).disabled).toBe(true);
    expect(within(groupCard(2)).getByLabelText(/Room/).getAttribute('aria-invalid')).toBe('false');
  });
  it('reports invalid form feedback and never calls the API', async () => {
    renderPage();
    await waitForLookups();
    submitForm();
    expect(await screen.findByText('Could not create the offering. Check the highlighted fields.')).toBeTruthy();
    expect(screen.getByText('Choose a catalogue course.')).toBeTruthy();
    expect(createOffering).not.toHaveBeenCalled();
    expect(within(groupCard(1)).getByLabelText(/Room/).getAttribute('aria-invalid')).toBe('true');
    choose('Catalogue course', COURSE);
    expect(screen.queryByText('Choose a catalogue course.')).toBeNull();
  });
  it('locks repeated submissions, exposes loading, renders server capacities and resets on success', async () => {
    let finish;
    createOffering.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    renderPage();
    await fill();
    fireEvent.click(screen.getByRole('switch'));
    submitForm();
    await waitFor(() => expect(screen.getByRole('button', { name: /Create offering/ }).disabled).toBe(true));
    submitForm();
    expect(createOffering).toHaveBeenCalledTimes(1);
    const result = buildOfferingPayload(draft());
    expect(createOffering).toHaveBeenCalledWith({ ...result, isPublished: true });
    await act(async () => finish({ ...result, _id: 'offering-id', isPublished: true,
      slots: [{ ...result.slots[0], _id: 'slot-id', assignedCount: 7, remainingCapacity: 23 }] }));
    expect(await screen.findByText('Course offering created')).toBeTruthy();
    expect(screen.getByRole('cell', { name: '7' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '23' })).toBeTruthy();
    expect(screen.getByText('Published')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /Catalogue course/ }).textContent).not.toContain('CSEN 102');
  });
  it('retains input, highlights backend detail paths, and permits retry after failure', async () => {
    createOffering.mockRejectedValue({ isAxiosError: true, response: { data: { message: 'Term not found', details: [{ path: 'term', message: 'Unknown term' }] } } });
    renderPage();
    await fill();
    submitForm();
    expect(await screen.findByText('Unknown term')).toBeTruthy();
    expect(screen.getByText('Check the highlighted fields.')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /Academic term/ }).getAttribute('aria-invalid')).toBe('true');
    expect(getOfferingServerFieldErrors({ response: { data: { message: 'Catalogue course not found' } } }, draft())).toEqual({ course: 'Catalogue course not found' });
    expect(getOfferingServerFieldErrors({ response: { data: { message: 'Academic term not found' } } }, draft())).toEqual({ term: 'Academic term not found' });
    expect(Object.keys(getOfferingServerFieldErrors({ response: { data: { message: 'Duplicate value for: course, term' } } }, draft()))).toEqual(['course', 'term']);
    expect(screen.getByRole('combobox', { name: /Catalogue course/ }).textContent).toContain(COURSE);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create offering' }).disabled).toBe(false));
    submitForm();
    await waitFor(() => expect(createOffering).toHaveBeenCalledTimes(2));
  });
  it('renders unpublished results and handles a later generic network error', async () => {
    const result = buildOfferingPayload(draft());
    createOffering.mockResolvedValueOnce({ ...result, _id: 'unpublished-id', slots: [{ ...result.slots[0], _id: 'slot', assignedCount: 0, remainingCapacity: 30 }] });
    renderPage();
    await fill();
    submitForm();
    expect(await screen.findByText('Unpublished')).toBeTruthy();
    createOffering.mockRejectedValueOnce(new Error('network'));
    await fill();
    submitForm();
    expect(await screen.findByText('Could not save')).toBeTruthy();
    expect(screen.getByText('Offering created')).toBeTruthy();
  });
  it('shows a retry when the course or term lookup fails', async () => {
    getTerms.mockRejectedValueOnce(new Error('offline'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitForLookups();
    expect(getTerms).toHaveBeenCalledTimes(2);
  });
});

// Group checks at this feature integration boundary.
describe('authorization integration', () => {
  // Verify the stated behavior with an independent input scenario.
  it.each([['administrator', 'offer'], ['advisor', 'home'], [null, 'login']])('routes %s safely', (role, expected) => {
    useAuth.mockReturnValue({ user: role ? { role } : null, loading: false });
    render(<MemoryRouter initialEntries={['/offerings']}><Routes>
      <Route path="/" element={<div>home</div>} /><Route path="/login" element={<div>login</div>} />
      <Route element={<ProtectedRoute roles={['administrator']} />}><Route path="/offerings" element={<div>offer</div>} /></Route>
    </Routes></MemoryRouter>);
    expect(screen.getByText(expected)).toBeTruthy();
    // Keep this callback scoped to the current test fixture.
    expect(navItems.find((item) => item.path === '/offerings').roles).toEqual(['administrator']);
  });
});
