import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import ReversalsPage from '../src/pages/extraHoursReversals/ReversalsPage';
import ReversalDetailsPage from '../src/pages/extraHoursReversals/ReversalDetailsPage';
import ReceiptPage from '../src/pages/myExtraHours/ReceiptPage';
import PaymentHistoryPage from '../src/pages/myExtraHours/PaymentHistoryPage';
import {
  getReversibleRequest,
  listReversibleRequests,
  reverseSettlement,
} from '../src/api/extraHoursReversals';
import { getMyRecordDocument, listMyPaymentHistory } from '../src/api/myExtraHours';

// REQ-102: the Coordinator or Administrator refunds a paid extra-hours charge to the wallet or cancels a deferred
// one, with a reason; the student then sees the reversal on their payment history and receipt.
vi.mock('../src/api/extraHoursReversals', () => ({
  listReversibleRequests: vi.fn(),
  getReversibleRequest: vi.fn(),
  reverseSettlement: vi.fn(),
}));
vi.mock('../src/api/myExtraHours', () => ({
  getMyRecordDocument: vi.fn(),
  downloadMyRecordPdf: vi.fn(),
  listMyPaymentHistory: vi.fn(),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const REQUEST_ID = '64b0000000000000000000a1';
const RECORD_ID = '64b0000000000000000000d1';

const paidRequest = (extra = {}) => ({
  id: REQUEST_ID,
  student: { id: 's1', fullName: 'Tarek Wael', studentId: '64-10001' },
  term: { academicYear: '2026/2027', season: 'Winter' },
  courses: [
    { courseCode: 'HUMA 201', hours: 2, isRepeat: false, subtotal: 1600 },
    { courseCode: 'CSEN 601', hours: 1, isRepeat: true, subtotal: 800 },
  ],
  totalHours: 3,
  totalCost: 2400,
  decidedAt: '2026-10-03T10:00:00.000Z',
  settlement: { status: 'paid', option: 'pay_now', method: 'wallet' },
  record: {
    id: RECORD_ID,
    status: 'paid',
    option: 'pay_now',
    method: 'wallet',
    amount: 2400,
    transactionRef: 'WAL-3F9A1C2B7D4E',
    deferredChargeRef: null,
    installment: null,
    paidAt: '2026-11-13T18:00:00.000Z',
    createdAt: '2026-11-13T18:00:00.000Z',
    reversal: null,
  },
  schedule: { status: 'draft', applied: false, courses: ['HUMA 201'] },
  action: 'refund',
  canReverse: true,
  ...extra,
});

const deferredRequest = () =>
  paidRequest({
    settlement: {
      status: 'deferred_to_next_installment',
      option: 'next_installment',
      method: null,
    },
    record: {
      id: RECORD_ID,
      status: 'deferred',
      option: 'next_installment',
      method: null,
      amount: 2400,
      transactionRef: null,
      deferredChargeRef: 'DEF-0A1B2C3D4E5F',
      installment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
      paidAt: null,
      createdAt: '2026-11-10T09:30:00.000Z',
      reversal: null,
    },
    schedule: { status: 'processed', applied: true, courses: ['HUMA 201'] },
    action: 'cancel_charge',
  });

const renderAt = (path) =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/extra-hours-refunds" element={<ReversalsPage />} />
          <Route path="/extra-hours-refunds/:id" element={<ReversalDetailsPage />} />
          <Route path="/extra-hours-payments" element={<PaymentHistoryPage />} />
          <Route path="/extra-hours-payments/:recordId" element={<ReceiptPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Extra-hours refunds list (REQ-102)', () => {
  it('lists paid, deferred and reversed requests and opens one', async () => {
    listReversibleRequests.mockResolvedValue({
      items: [
        { ...paidRequest(), courseCodes: ['HUMA 201', 'CSEN 601'] },
        {
          ...paidRequest({ id: 'r2', settlement: { status: 'refunded', option: 'pay_now' } }),
          courseCodes: ['CSEN 501'],
          action: null,
        },
      ],
      meta: { page: 1, limit: 20, total: 2, pages: 1 },
    });
    getReversibleRequest.mockResolvedValue(paidRequest());
    renderAt('/extra-hours-refunds');

    expect(await screen.findByText('HUMA 201, CSEN 601')).toBeTruthy();
    expect(screen.getByText('Refund to wallet')).toBeTruthy();
    expect(screen.getByText('Already reversed')).toBeTruthy();

    fireEvent.click(screen.getByText('HUMA 201, CSEN 601'));
    expect(await screen.findByRole('heading', { name: 'Tarek Wael - extra hours' })).toBeTruthy();
    expect(getReversibleRequest).toHaveBeenCalledWith(REQUEST_ID);
  });

  it('shows the error with a retry', async () => {
    listReversibleRequests.mockRejectedValueOnce({
      response: { data: { message: 'Could not reach the server' } },
    });
    listReversibleRequests.mockResolvedValueOnce({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderAt('/extra-hours-refunds');

    expect(await screen.findByText(/Could not reach the server/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByText('No paid or deferred requests')).toBeTruthy();
  });
});

describe('Refunding or cancelling one request (REQ-102)', () => {
  it('refunds a paid request with a reason and says what happened', async () => {
    getReversibleRequest.mockResolvedValueOnce(paidRequest());
    getReversibleRequest.mockResolvedValueOnce(
      paidRequest({
        settlement: { status: 'refunded', option: 'pay_now', method: 'wallet' },
        record: {
          ...paidRequest().record,
          status: 'refunded',
          reversal: { at: '2026-11-20T10:00:00.000Z', reason: 'Course dropped', by: 'Coordinator' },
        },
        action: null,
        canReverse: false,
      }),
    );
    reverseSettlement.mockResolvedValue({ removedCourses: ['HUMA 201'] });
    renderAt(`/extra-hours-refunds/${REQUEST_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Refund to wallet' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/EGP 2,400.00 goes back to the student's wallet/)).toBeTruthy();
    expect(
      within(dialog).getByText(/HUMA 201 will be removed from the advising schedule/),
    ).toBeTruthy();

    // a reason is required
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund' }));
    expect(await within(dialog).findByText('Write the reason before you continue.')).toBeTruthy();
    expect(reverseSettlement).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: '  Course dropped  ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund' }));
    await waitFor(() =>
      expect(reverseSettlement).toHaveBeenCalledWith(REQUEST_ID, 'Course dropped'),
    );
    expect(
      await screen.findByText(
        "Refunded EGP 2,400.00 to the student's wallet. HUMA 201 removed from the advising schedule.",
      ),
    ).toBeTruthy();

    // the page reloads and shows the reversal instead of the button
    expect(await screen.findByText('Refunded to the wallet')).toBeTruthy();
    expect(screen.getByText(/Reason: Course dropped/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refund to wallet' })).toBeNull();
  });

  it('cancels a deferred charge and says a processed schedule is left alone', async () => {
    getReversibleRequest.mockResolvedValue(deferredRequest());
    renderAt(`/extra-hours-refunds/${REQUEST_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel deferred charge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/removed from the student's next installment/)).toBeTruthy();
    expect(within(dialog).getByText(/already processed, so it is left as it is/)).toBeTruthy();
    expect(screen.getByText('DEF-0A1B2C3D4E5F')).toBeTruthy();
    // the submit button never reads like a second Cancel
    expect(within(dialog).getByRole('button', { name: 'Remove from installment' })).toBeTruthy();
    expect(within(dialog).getAllByRole('button', { name: /cancel/i })).toHaveLength(1);
  });

  it('says a request that is not paid, deferred or reversed was not found, with a way back', async () => {
    getReversibleRequest.mockRejectedValue({ response: { status: 404, data: { message: 'Not found' } } });
    renderAt(`/extra-hours-refunds/${REQUEST_ID}`);

    expect(await screen.findByText('Request not found')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to extra-hours refunds' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /retry|try again/i })).toBeNull();
  });

  it('shows a load error inside the page with a retry', async () => {
    getReversibleRequest
      .mockRejectedValueOnce({ response: { status: 500, data: { message: 'Could not reach the server' } } })
      .mockResolvedValueOnce(paidRequest());
    renderAt(`/extra-hours-refunds/${REQUEST_ID}`);

    expect(await screen.findByText('Could not reach the server')).toBeTruthy();
    expect(screen.getByText('Extra-hours request')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByRole('button', { name: 'Refund to wallet' })).toBeTruthy();
  });

  it('shows the server refusal in the dialog', async () => {
    getReversibleRequest.mockResolvedValue(paidRequest());
    reverseSettlement.mockRejectedValue({
      response: {
        data: { message: 'This payment was already refunded. It cannot be refunded twice' },
      },
    });
    renderAt(`/extra-hours-refunds/${REQUEST_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Refund to wallet' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Dropped' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund' }));
    expect(
      await within(dialog).findByText(
        'This payment was already refunded. It cannot be refunded twice',
      ),
    ).toBeTruthy();
  });

  it('closes the dialog with Cancel and changes nothing', async () => {
    getReversibleRequest.mockResolvedValue(paidRequest());
    renderAt(`/extra-hours-refunds/${REQUEST_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Refund to wallet' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(reverseSettlement).not.toHaveBeenCalled();
  });
});

describe('What the student sees after a reversal (REQ-102)', () => {
  it('keeps the receipt of a refunded payment, marked refunded with the reason', async () => {
    getMyRecordDocument.mockResolvedValue({
      id: RECORD_ID,
      kind: 'payment_receipt',
      title: 'Payment receipt',
      status: 'refunded',
      option: 'pay_now',
      amount: 2400,
      student: { fullName: 'Tarek Wael', studentId: '64-10001' },
      request: null,
      payment: { method: 'wallet', transactionRef: 'WAL-1', paidAt: '2026-11-13T18:00:00.000Z' },
      deferral: null,
      reversal: { at: '2026-11-20T10:00:00.000Z', reason: 'Course dropped' },
    });
    renderAt(`/extra-hours-payments/${RECORD_ID}`);

    expect(await screen.findByText('This payment was refunded')).toBeTruthy();
    expect(screen.getByText(/Reason: Course dropped/)).toBeTruthy();
  });

  it('links a refunded row to its receipt and a cancelled deferral to its confirmation', async () => {
    const row = (extra) => ({
      createdAt: '2026-11-13T18:00:00.000Z',
      option: 'pay_now',
      method: 'wallet',
      amount: 2400,
      transactionRef: null,
      deferredChargeRef: null,
      installment: null,
      paidAt: null,
      failureReason: null,
      reversal: null,
      request: { _id: REQUEST_ID, courseCodes: ['HUMA 201'], term: null },
      ...extra,
    });
    listMyPaymentHistory.mockResolvedValue({
      items: [
        row({
          _id: 'a',
          status: 'refunded',
          transactionRef: 'WAL-1',
          reversal: { at: '2026-11-20T10:00:00.000Z', reason: 'Course dropped' },
        }),
        row({
          _id: 'b',
          status: 'cancelled',
          option: 'next_installment',
          method: null,
          deferredChargeRef: 'DEF-1',
          reversal: { at: '2026-11-20T10:00:00.000Z', reason: '' },
        }),
        row({ _id: 'c', status: 'cancelled', transactionRef: 'cs_test_1' }),
      ],
      meta: { page: 1, limit: 20, total: 3, pages: 1 },
    });
    renderAt('/extra-hours-payments');

    expect(await screen.findByRole('button', { name: 'View receipt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View confirmation' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /View (receipt|confirmation)/ })).toHaveLength(2);
    expect(screen.getByText('Refunded to your wallet on 20 Nov 2026: Course dropped')).toBeTruthy();
    expect(screen.getByText('Charge cancelled on 20 Nov 2026')).toBeTruthy();
  });
});
