import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import OfferingDetails from '../src/components/OfferingDetails';
import { NotifyProvider } from '../src/ui';

// REQ-026 (delete an offering or a slot) and REQ-027 (publish or unpublish) on the offering details, built from the
// UI kit: every destructive step is confirmed, and a refusal from the server is shown.

const slot = {
  _id: 'slot1',
  type: 'lab',
  groupNumber: 1,
  day: 'Saturday',
  startTime: '08:00',
  endTime: '10:00',
  room: 'C6.01',
  maxCapacity: 20,
  assignedCount: 0,
  remainingCapacity: 20,
};
const offering = (extra = {}) => ({
  _id: 'o1',
  isPublished: true,
  term: { _id: 'spring', academicYear: '2026/2027', season: 'Spring' },
  course: { code: 'CSEN 801', name: 'Machine Learning' },
  instructors: ['Dr. Slim'],
  eligibleGroups: [{ major: 'CS', semester: 7 }],
  slots: [slot],
  ...extra,
});

// A refusal from the server, as the shared HTTP client receives it.
const refusal = (message) =>
  new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 409,
    data: { message },
  });

const renderDetails = (props) =>
  render(
    <NotifyProvider>
      <OfferingDetails offering={offering()} {...props} />
    </NotifyProvider>,
  );

it('asks before deleting the offering, then deletes it', async () => {
  const onDeleteOffering = vi.fn().mockResolvedValue(undefined);
  renderDetails({ onDeleteOffering });

  fireEvent.click(screen.getByRole('button', { name: 'Delete offering' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete this offering?' });
  expect(within(dialog).getByText(/CSEN 801 Machine Learning and all its slots/)).toBeTruthy();
  expect(onDeleteOffering).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(onDeleteOffering).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('keeps the delete dialog open and says why when the server refuses', async () => {
  const onDeleteSlot = vi
    .fn()
    .mockRejectedValue(
      refusal('This slot has 3 assigned student(s). Move or remove them before deleting it'),
    );
  renderDetails({ onDeleteSlot });

  fireEvent.click(screen.getByRole('button', { name: /^Delete lab group 1/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete this slot?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

  expect(
    await screen.findByText(/Could not delete it\. This slot has 3 assigned student/),
  ).toBeTruthy();
  expect(onDeleteSlot).toHaveBeenCalledWith('slot1');
  expect(screen.getByRole('dialog', { name: 'Delete this slot?' })).toBeTruthy();
});

it('closes the delete dialog with Cancel and deletes nothing', async () => {
  const onDeleteOffering = vi.fn();
  renderDetails({ onDeleteOffering });
  fireEvent.click(screen.getByRole('button', { name: 'Delete offering' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onDeleteOffering).not.toHaveBeenCalled();
});

it('publishes an unpublished offering at once', async () => {
  const onSetPublication = vi.fn().mockResolvedValue(undefined);
  render(
    <NotifyProvider>
      <OfferingDetails
        offering={offering({ isPublished: false })}
        onSetPublication={onSetPublication}
      />
    </NotifyProvider>,
  );
  expect(screen.getByText(/cannot be scheduled in this term/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  await waitFor(() => expect(onSetPublication).toHaveBeenCalledWith(true));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('asks before unpublishing and shows the refusal when a schedule uses the offering', async () => {
  const onSetPublication = vi
    .fn()
    .mockRejectedValue(refusal('An active schedule uses this offering'));
  renderDetails({ onSetPublication });

  fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
  const dialog = await screen.findByRole('dialog', { name: 'Unpublish this offering?' });
  expect(within(dialog).getByText(/no longer appear in schedule creation/)).toBeTruthy();
  expect(onSetPublication).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Unpublish' }));
  await waitFor(() => expect(onSetPublication).toHaveBeenCalledWith(false));
  expect(
    await screen.findByText(
      'Could not unpublish the offering. An active schedule uses this offering',
    ),
  ).toBeTruthy();
});

it('hides every action when no handlers are given (read only)', () => {
  renderDetails({});
  expect(screen.queryByRole('button', { name: 'Delete offering' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Unpublish' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add slot' })).toBeNull();
  expect(screen.getByText('Published')).toBeTruthy();
});
