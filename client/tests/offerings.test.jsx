import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import OfferingsPage from '../src/pages/OfferingsPage';
import ProtectedRoute from '../src/routes/ProtectedRoute';
import navItems from '../src/layouts/navItems';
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
// Enter a value through the real controlled input event.
function enter(label, value) { fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } }); }
// Choose through MUI's accessible combobox and listbox interaction.
function choose(label, value) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: new RegExp(label) }));
  fireEvent.click(screen.getByRole('option', { name: value, exact: true }));
}
// Wait until both existing reference APIs have populated the dropdowns.
async function waitForLookups() {
  await waitFor(() => expect(screen.getByRole('combobox', { name: /Catalogue course/ }).getAttribute('tabindex')).toBe('0'));
}
// Fill the minimum valid user-visible form using real inputs.
async function fill() {
  await waitForLookups();
  choose('Catalogue course', 'CSEN 102 - Introduction to Computer Science');
  choose('Academic term', '2026/2027 - Winter'); enter('Instructor 1 name', 'Instructor');
  choose('Eligible group 1 major', 'CS'); enter('Eligible group 1 semester', '7');
  enter('Group number (slot 1)', '1'); choose('Day \\(slot 1\\)', 'Saturday');
  enter('Room (slot 1)', 'C1'); enter('Start time (slot 1)', '08:00'); enter('End time (slot 1)', '10:00');
  enter('Maximum capacity (slot 1)', '30');
}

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
  // A queued feedback focus must remain safe if navigation unmounts the page first.
  it('handles delayed feedback after unmount without touching a missing element', () => {
    let focus;
    // Capture the browser callback to model navigation before the next animation frame.
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      focus = callback;
      return 1;
    });
    const { unmount } = render(<OfferingsPage />);
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    unmount();
    expect(focus).toBeTypeOf('function');
    // Execute the genuine delayed page callback after the feedback ref has been cleared.
    expect(() => focus()).not.toThrow();
    frame.mockRestore();
  });
  // Verify the stated behavior with an independent input scenario.
  it('adds/removes instructors, groups and all slot types while preserving row values', { timeout: 20000 }, async () => {
    render(<OfferingsPage />); await waitForLookups(); choose('Catalogue course', 'CSEN 102 - Introduction to Computer Science');
    for (const name of ['Add instructor', 'Add eligible group', 'Add tutorial', 'Add lab', 'Add lecture']) fireEvent.click(screen.getByRole('button', { name, exact: true }));
    expect(screen.getByLabelText(/Instructor 2 name/)).toBeTruthy();
    enter('Instructor 1 name', 'First instructor');
    enter('Instructor 2 name', 'Second instructor');
    expect(screen.getByLabelText(/Instructor 1 name/).value).toBe('First instructor');
    expect(screen.getByLabelText(/Maximum capacity \(slot 4\)/)).toBeTruthy();
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(screen.getByLabelText(/Room \(slot 2\)/).getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Remove instructor 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove eligible group 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove slot 2' }));
    expect(screen.queryByLabelText(/Instructor 2 name/)).toBeNull();
    expect(screen.getByRole('combobox', { name: /Catalogue course/ }).textContent).toContain('CSEN 102 - Introduction to Computer Science');
    expect(screen.getByRole('button', { name: 'Remove instructor 1' }).disabled).toBe(true);
    expect(screen.getByLabelText(/Room \(slot 2\)/).getAttribute('aria-invalid')).toBe('false');
  });
  // Verify the stated behavior with an independent input scenario.
  it('reports invalid form feedback and never calls the API', async () => {
    const scroll = vi.fn();
    const originalScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    render(<OfferingsPage />); fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(await screen.findByText('Choose a catalogue course.')).toBeTruthy();
    expect(createOffering).not.toHaveBeenCalled();
    const course = screen.getByRole('combobox', { name: /Catalogue course/ });
    expect(course.closest('[data-error-path]')).not.toBeNull();
    expect(screen.getByLabelText(/Room \(slot 1\)/).getAttribute('aria-invalid')).toBe('true');
    // The first invalid control receives focus without scrolling the feedback banner.
    await waitFor(() => expect(document.activeElement).toBe(course));
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(scroll.mock.instances[0].getAttribute('data-error-path')).toBe('course');
    choose('Catalogue course', 'CSEN 102 - Introduction to Computer Science');
    expect(course.closest('[data-error-path]')).toBeNull();
    choose('Academic term', '2026/2027 - Winter');
    enter('Instructor 1 name', 'Instructor');
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    const major = screen.getByRole('combobox', { name: /Eligible group 1 major/ });
    // Select fields receive their accessible control's focus in visible form order.
    await waitFor(() => expect(document.activeElement).toBe(major));
    expect(major.getAttribute('aria-invalid')).toBe('true');
    await fill();
    enter('Room (slot 1)', '');
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    const room = screen.getByLabelText(/Room \(slot 1\)/);
    // A nested slot error scrolls to that exact field, regardless of its page position.
    await waitFor(() => expect(document.activeElement).toBe(room));
    expect(scroll.mock.instances.at(-1).getAttribute('data-error-path')).toBe('slots.0.room');
    enter('Room (slot 1)', 'C1');
    fireEvent.click(screen.getByRole('button', { name: 'Add lab', exact: true }));
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    const laterGroup = screen.getByLabelText(/Group number \(slot 2\)/);
    // Newly added slots retain their exact numeric API index in error feedback.
    await waitFor(() => expect(document.activeElement).toBe(laterGroup));
    expect(scroll.mock.instances.at(-1).getAttribute('data-error-path')).toBe('slots.1.groupNumber');
    fireEvent.click(screen.getByRole('button', { name: 'Remove slot 1', exact: true }));
    expect(screen.getByRole('combobox', { name: /Type \(slot 1\)/ }).textContent).toBe('lab');
    expect(screen.getByLabelText(/Group number \(slot 1\)/).getAttribute('aria-invalid')).toBe('false');
    Element.prototype.scrollIntoView = originalScroll;
  });
  // Verify the stated behavior with an independent input scenario.
  it('locks repeated submissions, exposes loading, renders server capacities and resets on success', async () => {
    let finish;
    // Keep this callback scoped to the current test fixture.
    createOffering.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    render(<OfferingsPage />); await fill(); fireEvent.click(screen.getByRole('switch'));
    const form = screen.getByRole('button', { name: 'Create offering' }).closest('form');
    fireEvent.submit(form); fireEvent.submit(form);
    expect(createOffering).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Creating offering...' }).disabled).toBe(true);
    const result = buildOfferingPayload(draft());
    // Keep this callback scoped to the current test fixture.
    await act(async () => finish({ ...result, _id: 'offering-id', isPublished: true,
      slots: [{ ...result.slots[0], _id: 'slot-id', assignedCount: 7, remainingCapacity: 23 }] }));
    expect(screen.getByText('Course offering created successfully.')).toBeTruthy();
    expect(screen.getByRole('cell', { name: '7' })).toBeTruthy(); expect(screen.getByRole('cell', { name: '23' })).toBeTruthy();
    expect(screen.getByText('Published')).toBeTruthy(); expect(screen.getByRole('combobox', { name: /Catalogue course/ }).textContent).not.toContain('CSEN 102');
  });
  // Verify the stated behavior with an independent input scenario.
  it('retains input, exposes backend detail paths, and permits retry after failure', async () => {
    createOffering.mockRejectedValue({ isAxiosError: true, response: { data: { message: 'Term not found', details: [{ path: 'term', message: 'Unknown term' }] } } });
    render(<OfferingsPage />); await fill(); fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(await screen.findByText('Term not found')).toBeTruthy(); expect(screen.getByText('term: Unknown term')).toBeTruthy();
    const term = screen.getByRole('combobox', { name: /Academic term/ });
    expect(term.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Unknown term')).toBeTruthy();
    // Request completion re-enables the precise invalid field before delayed focus.
    await waitFor(() => expect(document.activeElement).toBe(term));
    expect(getOfferingServerFieldErrors({ response: { data: { message: 'Catalogue course not found' } } }, draft())).toEqual({ course: 'Catalogue course not found' });
    expect(getOfferingServerFieldErrors({ response: { data: { message: 'Academic term not found' } } }, draft())).toEqual({ term: 'Academic term not found' });
    expect(Object.keys(getOfferingServerFieldErrors({ response: { data: { message: 'Duplicate value for: course, term' } } }, draft()))).toEqual(['course', 'term']);
    expect(screen.getByRole('combobox', { name: /Catalogue course/ }).textContent).toContain('CSEN 102 - Introduction to Computer Science');
    // Keep this callback scoped to the current test fixture.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create offering' }).disabled).toBe(false));
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    // Keep this callback scoped to the current test fixture.
    await waitFor(() => expect(createOffering).toHaveBeenCalledTimes(2));
  });
  // Exercise unpublished server responses and failures lacking optional validation details.
  it('renders unpublished results and handles a later generic network error', async () => {
    const result = buildOfferingPayload(draft());
    createOffering.mockResolvedValueOnce({ ...result, _id: 'unpublished-id', slots: [{ ...result.slots[0], _id: 'slot', assignedCount: 0, remainingCapacity: 30 }] });
    render(<OfferingsPage />); await fill();
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(await screen.findByText('Unpublished')).toBeTruthy();
    createOffering.mockRejectedValueOnce(new Error('network'));
    await fill(); fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(await screen.findByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText('Created offering')).toBeTruthy();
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
