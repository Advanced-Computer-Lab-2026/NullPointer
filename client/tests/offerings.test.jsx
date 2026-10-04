import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import OfferingsPage from '../src/pages/OfferingsPage';
import ProtectedRoute from '../src/routes/ProtectedRoute';
import navItems from '../src/layouts/navItems';
import { createOffering } from '../src/api/offerings';
import { buildOfferingPayload, createOfferingDraft, createSlot, validateOfferingDraft } from '../src/utils/offerings';

// Isolate this external boundary while preserving actual component behavior.
vi.mock('../src/api/offerings', () => ({ createOffering: vi.fn() }));
// Isolate this external boundary while preserving actual component behavior.
vi.mock('../src/hooks/useAuth', () => ({ default: vi.fn() }));
import useAuth from '../src/hooks/useAuth';
// Reset request and authentication state before each independent scenario.
beforeEach(() => { vi.clearAllMocks(); });
// Create valid form values without adding automatic sample data to the product.
function draft() {
  const data = createOfferingDraft();
  data.course = { code: ' CSEN 704 ', name: ' Software Engineering ' };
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
// Fill the minimum valid user-visible form using real inputs.
function fill() {
  enter('Course code', 'CSEN 704'); enter('Course name', 'Software Engineering');
  enter('Academic term ID', '64b000000000000000000001'); enter('Instructor 1 name', 'Instructor');
  choose('Eligible group 1 major', 'CS'); enter('Eligible group 1 semester', '7');
  enter('Group number (slot 1)', '1'); choose('Day \\(slot 1\\)', 'Saturday');
  enter('Room (slot 1)', 'C1'); enter('Start time (slot 1)', '08:00'); enter('End time (slot 1)', '10:00');
  enter('Maximum capacity (slot 1)', '30');
}

// Group checks at this feature integration boundary.
describe('offering draft contract', () => {
  // Verify the stated behavior with an independent input scenario.
  it('starts blank with one lecture and distinct stable row keys', () => {
    const data = createOfferingDraft(); expect(data.course.code).toBe(''); expect(data.isPublished).toBe(false);
    expect(data.slots[0].type).toBe('lecture'); expect(data.slots[0].room).toBe('');
    expect(createSlot('lab').key).not.toBe(createSlot('lab').key);
  });
  // Verify the stated behavior with an independent input scenario.
  it('preserves exact code, trims names, converts numbers, excludes UI keys and owned counts', () => {
    const data = draft(); expect(validateOfferingDraft(data)).toBe('');
    const result = buildOfferingPayload(data);
    expect(result.course).toEqual({ code: ' CSEN 704 ', name: 'Software Engineering' });
    expect(result.slots[0]).toEqual({ type: 'lecture', groupNumber: 1, day: 'Saturday', room: 'C1', startTime: '08:00', endTime: '10:00', maxCapacity: 30 });
    expect(result.instructors).toEqual(['Instructor']); expect(result.eligibleGroups[0].semester).toBe(7);
  });
  // Target each client validation branch with a minimal invalid mutation.
  it.each(['course', 'term', 'instructor', 'major', 'semester', 'lecture', 'type', 'day', 'start', 'end', 'room', 'group', 'capacity'])('rejects invalid %s', (rule) => {
    const data = draft();
    if (rule === 'course') data.course.code = ' ';
    if (rule === 'term') data.term = 'bad';
    if (rule === 'instructor') data.instructors[0].name = ' ';
    if (rule === 'major') data.eligibleGroups[0].major = 'MET';
    if (rule === 'semester') data.eligibleGroups[0].semester = '13';
    if (rule === 'lecture') data.slots[0].type = 'lab';
    if (rule === 'type') data.slots.push({ ...data.slots[0], type: 'bad' });
    if (rule === 'day') data.slots[0].day = 'Friday';
    if (rule === 'start') data.slots[0].startTime = '24:00';
    if (rule === 'end') data.slots[0].endTime = '08:00';
    if (rule === 'room') data.slots[0].room = '';
    if (rule === 'group') data.slots[0].groupNumber = '1.5';
    if (rule === 'capacity') data.slots[0].maxCapacity = '0';
    expect(validateOfferingDraft(data)).not.toBe('');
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
  it('adds/removes instructors, groups and all slot types while preserving row values', () => {
    render(<OfferingsPage />); enter('Course code', 'CSEN 704');
    for (const name of ['Add instructor', 'Add eligible group', 'Add tutorial', 'Add lab', 'Add lecture']) fireEvent.click(screen.getByRole('button', { name, exact: true }));
    expect(screen.getByLabelText(/Instructor 2 name/)).toBeTruthy();
    enter('Instructor 1 name', 'First instructor');
    enter('Instructor 2 name', 'Second instructor');
    expect(screen.getByLabelText(/Instructor 1 name/).value).toBe('First instructor');
    expect(screen.getByLabelText(/Maximum capacity \(slot 4\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove instructor 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove eligible group 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove slot 2' }));
    expect(screen.queryByLabelText(/Instructor 2 name/)).toBeNull();
    expect(screen.getByLabelText(/Course code/).value).toBe('CSEN 704');
    expect(screen.getByRole('button', { name: 'Remove instructor 1' }).disabled).toBe(true);
  });
  // Verify the stated behavior with an independent input scenario.
  it('reports invalid form feedback and never calls the API', async () => {
    render(<OfferingsPage />); fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(await screen.findByText('Enter the exact curriculum course code and course name.')).toBeTruthy();
    expect(createOffering).not.toHaveBeenCalled();
  });
  // Verify the stated behavior with an independent input scenario.
  it('locks repeated submissions, exposes loading, renders server capacities and resets on success', async () => {
    let finish;
    // Keep this callback scoped to the current test fixture.
    createOffering.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    render(<OfferingsPage />); fill(); fireEvent.click(screen.getByRole('switch'));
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
    expect(screen.getByText('Published')).toBeTruthy(); expect(screen.getByLabelText(/Course code/).value).toBe('');
  });
  // Verify the stated behavior with an independent input scenario.
  it('retains input, exposes backend detail paths, and permits retry after failure', async () => {
    createOffering.mockRejectedValue({ isAxiosError: true, response: { data: { message: 'Term not found', details: [{ path: 'term', message: 'Unknown term' }] } } });
    render(<OfferingsPage />); fill(); fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(await screen.findByText('Term not found')).toBeTruthy(); expect(screen.getByText('term: Unknown term')).toBeTruthy();
    expect(screen.getByLabelText(/Course code/).value).toBe('CSEN 704');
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
    render(<OfferingsPage />); fill();
    fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
    expect(await screen.findByText('Unpublished')).toBeTruthy();
    createOffering.mockRejectedValueOnce(new Error('network'));
    fill(); fireEvent.submit(screen.getByRole('button', { name: 'Create offering' }).closest('form'));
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
