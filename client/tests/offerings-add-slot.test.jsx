import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import OfferingDetails from '../src/components/OfferingDetails';

// REQ-025: the Add slot dialog. The server rules are tested in server/tests/offering-add-slot.test.js.

const offering = {
  _id: 'o1', isPublished: false,
  term: { _id: 'spring', academicYear: '2026/2027', season: 'Spring' },
  course: { code: 'CSEN 801', name: 'Machine Learning' },
  instructors: ['Test Instructor'],
  eligibleGroups: [{ major: 'CS', semester: 1 }],
  slots: [{ _id: 'slot1', type: 'lab', groupNumber: 1, day: 'Saturday', startTime: '21:00', endTime: '22:00',
    room: '205', maxCapacity: 30, assignedCount: 0, remainingCapacity: 30 }],
};

beforeEach(() => { vi.resetAllMocks(); });

function fill(dialog) {
  fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'tutorial' } });
  fireEvent.change(within(dialog).getByLabelText('Group number'), { target: { value: '4' } });
  fireEvent.change(within(dialog).getByLabelText('Day'), { target: { value: 'Monday' } });
  fireEvent.change(within(dialog).getByLabelText('Room'), { target: { value: ' C3.201 ' } });
  fireEvent.change(within(dialog).getByLabelText('Start'), { target: { value: '10:00' } });
  fireEvent.change(within(dialog).getByLabelText('End'), { target: { value: '11:30' } });
  fireEvent.change(within(dialog).getByLabelText('Maximum capacity'), { target: { value: '25' } });
}

it('sends every field of the new slot, with numbers as numbers and the room trimmed', async () => {
  const onAddSlot = vi.fn().mockResolvedValue(undefined);
  render(<OfferingDetails offering={offering} onAddSlot={onAddSlot} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add slot' }));
  const dialog = screen.getByRole('dialog', { name: 'Add slot' });
  fill(dialog);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onAddSlot).toHaveBeenCalledWith({
    type: 'tutorial', groupNumber: 4, day: 'Monday', startTime: '10:00', endTime: '11:30',
    room: 'C3.201', maxCapacity: 25,
  });
});

it('keeps the dialog open with the server\'s reason when the slot is a duplicate', async () => {
  const refusal = new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 400, data: { success: false, message: 'Slots must be distinct' },
  });
  const onAddSlot = vi.fn().mockRejectedValue(refusal);
  render(<OfferingDetails offering={offering} onAddSlot={onAddSlot} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add slot' }));
  const dialog = screen.getByRole('dialog', { name: 'Add slot' });
  fill(dialog);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));

  expect(await within(dialog).findByText('Slots must be distinct')).toBeTruthy();
  expect(screen.getByRole('dialog', { name: 'Add slot' })).toBeTruthy();
});

it('hides the Add slot button when no handler is given', () => {
  render(<OfferingDetails offering={offering} />);
  expect(screen.queryByRole('button', { name: 'Add slot' })).toBeNull();
});
