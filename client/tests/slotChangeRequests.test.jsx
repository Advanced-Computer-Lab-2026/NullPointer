import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';
import SlotChangeRequestsPage from '../src/pages/slotChangeRequests/SlotChangeRequestsPage';
import { NotifyProvider } from '../src/ui';
import {
  createSlotChangeRequest,
  getSlotChangeOptions,
  listMySlotChangeRequests,
  withdrawSlotChangeRequest,
} from '../src/api/slotChangeRequests';

// REQ-040 to 042: the Slot-change requests page. The rules are tested in server/tests/slot-change-requests.test.js.

vi.mock('../src/api/slotChangeRequests', () => ({
  getSlotChangeOptions: vi.fn(),
  listMySlotChangeRequests: vi.fn(),
  createSlotChangeRequest: vi.fn(),
  withdrawSlotChangeRequest: vi.fn(),
}));

const LECTURE = {
  offering: 'o1',
  courseCode: 'CSEN 701',
  slotType: 'lecture',
  slotId: 's1',
  week: null,
  groupNumber: 1,
  day: 'Sunday',
  startTime: '08:15',
  endTime: '09:45',
  room: 'H5',
  hasPendingRequest: false,
};
const TUTORIAL = {
  ...LECTURE,
  slotType: 'tutorial',
  slotId: 's2',
  day: 'Monday',
  room: 'C5.201',
  hasPendingRequest: true,
};
const OPEN_OPTIONS = { canRequest: true, reason: '', slots: [LECTURE, TUTORIAL] };
const PENDING = {
  _id: 'r1',
  courseCode: 'CSEN 701',
  slotType: 'tutorial',
  currentSlot: {
    day: 'Monday',
    startTime: '10:00',
    endTime: '11:30',
    room: 'C5.201',
    groupNumber: 1,
  },
  preferenceNote: 'Group 2 please',
  status: 'pending',
  createdAt: '2026-11-01T10:00:00.000Z',
  response: { note: '', decidedAt: null, decidedBy: null, replacementSlot: null },
};
const APPROVED = {
  ...PENDING,
  _id: 'r2',
  slotType: 'lecture',
  status: 'approved',
  response: {
    note: 'Moved you to group 2',
    decidedAt: '2026-11-02T10:00:00.000Z',
    decidedBy: { fullName: 'Hana Adel', role: 'advisor' },
    replacementSlot: {
      day: 'Tuesday',
      startTime: '10:00',
      endTime: '11:30',
      room: 'C5.202',
      groupNumber: 2,
    },
  },
};
const page = (items) => ({
  items,
  meta: { page: 1, limit: 20, total: items.length, pages: items.length ? 1 : 0 },
});

beforeEach(() => {
  vi.resetAllMocks();
  getSlotChangeOptions.mockResolvedValue(OPEN_OPTIONS);
  listMySlotChangeRequests.mockResolvedValue(page([PENDING, APPROVED]));
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <NotifyProvider>
        <SlotChangeRequestsPage />
      </NotifyProvider>
    </MemoryRouter>,
  );

// Opens the request form and returns the dialog.
async function openForm() {
  renderPage();
  const button = await screen.findByRole('button', { name: 'Request a slot change' });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  return screen.findByRole('dialog', { name: 'Request a slot change' });
}

describe('SlotChangeRequestsPage: my requests (REQ-041)', () => {
  it('lists my requests with their status', async () => {
    renderPage();
    // Both test requests are for the same current slot, so it appears once per row.
    expect((await screen.findAllByText('Monday 10:00-11:30, C5.201 (group 1)')).length).toBe(2);
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Approved').length).toBeGreaterThan(0);
  });

  it('slides the page to the details card every time a request is pressed', async () => {
    // jsdom has no scrollIntoView, so a stand-in records the calls and which card they came from.
    const scrolled = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView(options) {
      scrolled.push({ text: this.textContent, options });
    };
    try {
      renderPage();
      const approvedChip = (await screen.findAllByText('Approved'))[0];
      fireEvent.click(approvedChip);
      await screen.findByText('Moved you to group 2');
      await waitFor(() => expect(scrolled.length).toBe(1));
      expect(scrolled[0].text).toContain('Moved you to group 2');
      expect(scrolled[0].options).toMatchObject({ behavior: 'smooth', block: 'start' });

      // Pressing the same request again slides there again.
      fireEvent.click(approvedChip);
      await waitFor(() => expect(scrolled.length).toBe(2));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('shows the response, who gave it and the approved replacement slot', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByText('Approved'))[0]);
    expect(await screen.findByText('Moved you to group 2')).toBeTruthy();
    expect(screen.getByText('Hana Adel (Advisor)')).toBeTruthy();
    expect(screen.getByText('Tuesday 10:00-11:30, C5.202 (group 2)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Withdraw request' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Moved you to group 2')).toBeNull();
  });

  it('never shows a developer text when the server route is missing, only what to do next', async () => {
    const missingRoute = (url) =>
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 404,
        data: { success: false, message: `Route not found: GET ${url}` },
      });
    getSlotChangeOptions.mockRejectedValue(missingRoute('/api/slot-change-requests/options'));
    listMySlotChangeRequests.mockRejectedValue(missingRoute('/api/slot-change-requests?page=1'));
    renderPage();
    expect(await screen.findByText('Could not load your schedule')).toBeTruthy();
    expect(await screen.findByText('Could not load your requests')).toBeTruthy();
    expect(
      screen.getAllByText('Something went wrong on our side. Try again in a moment.').length,
    ).toBe(2);
    expect(screen.queryByText(/Route not found/)).toBeNull();
    expect(screen.queryByText(/\/api\//)).toBeNull();
  });

  it('says what the area is for when there are no requests', async () => {
    listMySlotChangeRequests.mockResolvedValue(page([]));
    renderPage();
    expect(await screen.findByText('No slot-change requests yet')).toBeTruthy();
  });
});

describe('SlotChangeRequestsPage: request a slot change (REQ-040)', () => {
  it('requires a slot, then sends the chosen slot and note', async () => {
    createSlotChangeRequest.mockResolvedValue({ _id: 'r3', status: 'pending' });
    const dialog = await openForm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await within(dialog).findByText('Choose the slot you want to change')).toBeTruthy();
    expect(createSlotChangeRequest).not.toHaveBeenCalled();

    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: /Slot to change/ }));
    fireEvent.click(screen.getByRole('option', { name: /CSEN 701 Lecture, Sunday 08:15-09:45/ }));
    fireEvent.change(within(dialog).getByLabelText('Preference note (optional)'), {
      target: { value: 'Group 2 on Tuesday' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));

    await waitFor(() =>
      expect(createSlotChangeRequest).toHaveBeenCalledWith({
        offeringId: 'o1',
        slotId: 's1',
        preferenceNote: 'Group 2 on Tuesday',
      }),
    );
    expect(await screen.findByText('Slot-change request sent')).toBeTruthy();
    await waitFor(() => expect(getSlotChangeOptions).toHaveBeenCalledTimes(2));
  });

  it('does not let the student pick a slot that already has a pending request', async () => {
    const dialog = await openForm();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: /Slot to change/ }));
    const option = screen.getByRole('option', { name: /CSEN 701 Tutorial.*request pending/ });
    expect(option.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows the server reason when the request is refused', async () => {
    createSlotChangeRequest.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 403,
        data: { success: false, message: 'The advising deadline for Winter 2026/2027 has passed' },
      }),
    );
    const dialog = await openForm();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: /Slot to change/ }));
    fireEvent.click(screen.getByRole('option', { name: /CSEN 701 Lecture/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(
      (await screen.findAllByText('The advising deadline for Winter 2026/2027 has passed')).length,
    ).toBeGreaterThan(0);
  });

  it('explains why no request can be made and disables the button', async () => {
    getSlotChangeOptions.mockResolvedValue({
      canRequest: false,
      reason: 'Slot changes can be requested only while your schedule is ready for your review',
      slots: [],
    });
    renderPage();
    expect(await screen.findByText('You cannot request a slot change right now')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Request a slot change' }).disabled).toBe(true);
  });
});

describe('SlotChangeRequestsPage: withdraw (REQ-042)', () => {
  it('asks first, then withdraws the pending request and reloads', async () => {
    withdrawSlotChangeRequest.mockResolvedValue({ _id: 'r1', status: 'withdrawn' });
    renderPage();
    fireEvent.click((await screen.findAllByText('Pending'))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw request' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Withdraw this slot-change request?',
    });
    expect(withdrawSlotChangeRequest).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => expect(withdrawSlotChangeRequest).toHaveBeenCalledWith('r1'));
    expect(await screen.findByText('Slot-change request withdrawn')).toBeTruthy();
    await waitFor(() =>
      expect(listMySlotChangeRequests.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
  });

  it('does nothing when the student cancels', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByText('Pending'))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw request' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(withdrawSlotChangeRequest).not.toHaveBeenCalled();
  });
});
