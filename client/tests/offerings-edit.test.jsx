import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import OfferingDetails from '../src/components/OfferingDetails';
import ViewOfferingsPage from '../src/pages/ViewOfferingsPage';
import { getTerms } from '../src/api/terms';
import { getOffering, listOfferings, updateOffering, updateSlot } from '../src/api/offerings';

// REQ-025: the Edit offering and Edit slot dialogs. The API calls are mocked; the server rules are
// tested in server/tests/offering-update.test.js.
vi.mock('../src/api/terms', () => ({ getTerms: vi.fn() }));
vi.mock('../src/api/offerings', () => ({
  getOffering: vi.fn(), listOfferings: vi.fn(), updateOffering: vi.fn(), updateSlot: vi.fn(),
  deleteOffering: vi.fn(), deleteSlot: vi.fn(), setPublication: vi.fn(), addSlot: vi.fn(),
}));

const term = { _id: 'spring', academicYear: '2026/2027', season: 'Spring' };
const slot = {
  _id: 'slot1', type: 'lab', groupNumber: 1, day: 'Saturday', startTime: '21:00', endTime: '22:00',
  room: '205', maxCapacity: 30, assignedCount: 4, remainingCapacity: 26,
};
const offering = {
  _id: 'o1', term, isPublished: false,
  course: { code: 'CSEN 801', name: 'Machine Learning' },
  instructors: ['Test Instructor'],
  eligibleGroups: [{ major: 'CS', semester: 1 }],
  slots: [slot],
};
const editSlotButton = () => screen.getByRole('button', { name: /^Edit lab group 1/ });

function renderDetails() {
  const onUpdateOffering = vi.fn().mockResolvedValue(undefined);
  const onUpdateSlot = vi.fn().mockResolvedValue(undefined);
  render(<OfferingDetails offering={offering} onUpdateOffering={onUpdateOffering} onUpdateSlot={onUpdateSlot} />);
  return { onUpdateOffering, onUpdateSlot };
}

beforeEach(() => { vi.resetAllMocks(); });

it('sends trimmed instructors and the edited eligible groups', async () => {
  const { onUpdateOffering } = renderDetails();
  fireEvent.click(screen.getByRole('button', { name: 'Edit offering' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit offering' });
  expect(within(dialog).getByLabelText('Instructors').value).toBe('Test Instructor');

  fireEvent.change(within(dialog).getByLabelText('Instructors'), { target: { value: ' Dr. Slim , , Dr. Nada ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add eligible group' }));
  fireEvent.mouseDown(within(dialog).getAllByRole('combobox', { name: 'Major' })[1]);
  fireEvent.click(screen.getByRole('option', { name: 'DMET' }));
  const semesters = within(dialog).getAllByLabelText('Semester');
  fireEvent.change(semesters[1], { target: { value: '2' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onUpdateOffering).toHaveBeenCalledWith({
    instructors: ['Dr. Slim', 'Dr. Nada'],
    eligibleGroups: [{ major: 'CS', semester: 1 }, { major: 'DMET', semester: 2 }],
  });
});

it('refuses empty instructors and keeps at least one eligible group without calling the server', () => {
  const { onUpdateOffering } = renderDetails();
  fireEvent.click(screen.getByRole('button', { name: 'Edit offering' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit offering' });

  fireEvent.change(within(dialog).getByLabelText('Instructors'), { target: { value: ' , ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  expect(within(dialog).getByText('Enter at least one instructor.')).toBeTruthy();

  // The last eligible group cannot be removed, so an offering always keeps one.
  expect(within(dialog).getByRole('button', { name: 'Remove group 1' }).disabled).toBe(true);
  expect(onUpdateOffering).not.toHaveBeenCalled();
});

it('Cancel closes the offering dialog without saving, and it reopens with the saved values', () => {
  const { onUpdateOffering } = renderDetails();
  fireEvent.click(screen.getByRole('button', { name: 'Edit offering' }));
  fireEvent.change(screen.getByLabelText('Instructors'), { target: { value: 'Someone Else' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onUpdateOffering).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Edit offering' }));
  expect(screen.getByLabelText('Instructors').value).toBe('Test Instructor');
});

it('sends only the slot fields that changed, with numbers as numbers and the room trimmed', async () => {
  const { onUpdateSlot } = renderDetails();
  fireEvent.click(editSlotButton());
  const dialog = screen.getByRole('dialog', { name: 'Edit lab group 1' });
  expect(within(dialog).getByText('At least 4 (students already assigned).')).toBeTruthy();

  fireEvent.change(within(dialog).getByLabelText('Room'), { target: { value: '  C7.01 ' } });
  fireEvent.change(within(dialog).getByLabelText('Maximum capacity'), { target: { value: '25' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onUpdateSlot).toHaveBeenCalledWith('slot1', { room: 'C7.01', maxCapacity: 25 });
});

it('sends nothing when no slot field changed', () => {
  const { onUpdateSlot } = renderDetails();
  fireEvent.click(editSlotButton());
  fireEvent.change(screen.getByLabelText('Room'), { target: { value: ' 205 ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onUpdateSlot).not.toHaveBeenCalled();
});

it('keeps the slot dialog open with the server\'s reason when the save is refused', async () => {
  const { onUpdateSlot } = renderDetails();
  onUpdateSlot.mockRejectedValue(new AxiosError('Request failed with status code 400', 'ERR_BAD_REQUEST',
    undefined, undefined, { status: 400, data: { success: false, message: 'endTime must be after startTime' } }));
  fireEvent.click(editSlotButton());
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '22:30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  const dialog = screen.getByRole('dialog', { name: 'Edit lab group 1' });
  expect(await within(dialog).findByText('endTime must be after startTime')).toBeTruthy();
  expect(onUpdateSlot).toHaveBeenCalledWith('slot1', { startTime: '22:30' });
  expect(within(dialog).getByRole('button', { name: 'Save changes' }).disabled).toBe(false);
  expect(screen.getByLabelText('Start time').value).toBe('22:30');
});

it('hides the Edit buttons when no update handlers are given', () => {
  render(<OfferingDetails offering={offering} />);
  expect(screen.queryByRole('button', { name: 'Edit offering' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Edit lab/ })).toBeNull();
});

it('on the View offerings page, a saved slot edit updates the table and shows a notice', async () => {
  getTerms.mockResolvedValue([term]);
  listOfferings.mockResolvedValue({ offerings: [offering], meta: { page: 1, limit: 10, total: 1, pages: 1 } });
  getOffering.mockResolvedValue(offering);
  updateSlot.mockResolvedValue({ ...offering, slots: [{ ...slot, room: 'C7.01' }] });
  updateOffering.mockResolvedValue({ ...offering, instructors: ['Dr. Slim'] });

  render(
    <MemoryRouter>
      <NotifyProvider>
        <ViewOfferingsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Academic term' }));
  fireEvent.click(screen.getByRole('option', { name: '2026/2027 — Spring' }));
  fireEvent.click(await screen.findByRole('button', { name: 'View details for CSEN 801' }));

  fireEvent.click(await screen.findByRole('button', { name: /^Edit lab group 1/ }));
  fireEvent.change(screen.getByLabelText('Room'), { target: { value: 'C7.01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(await screen.findByText('Teaching group updated', {}, { timeout: 3000 })).toBeTruthy();
  expect(updateSlot).toHaveBeenCalledWith('o1', 'slot1', { room: 'C7.01' });
  expect(await screen.findByRole('cell', { name: 'C7.01' }, { timeout: 3000 })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Edit offering' }));
  fireEvent.change(screen.getByLabelText('Instructors'), { target: { value: 'Dr. Slim' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Offering updated', {}, { timeout: 3000 })).toBeTruthy();
  expect(updateOffering).toHaveBeenCalledWith('o1', {
    instructors: ['Dr. Slim'], eligibleGroups: [{ major: 'CS', semester: 1 }],
  });
});
