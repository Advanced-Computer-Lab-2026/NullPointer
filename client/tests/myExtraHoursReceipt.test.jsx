import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import ReceiptPage from '../src/pages/myExtraHours/ReceiptPage';
import PaymentHistoryPage from '../src/pages/myExtraHours/PaymentHistoryPage';
import SettlementPage from '../src/pages/myExtraHours/SettlementPage';
import {
  downloadMyRecordPdf,
  getMyRecordDocument,
  getMySettlement,
  listMyPaymentHistory,
} from '../src/api/myExtraHours';

// REQ-094: an advising student views and downloads a payment receipt or a deferred-payment confirmation, from the
// settlement page and from Payment history.
vi.mock('../src/api/myExtraHours', () => ({
  getMyRecordDocument: vi.fn(),
  downloadMyRecordPdf: vi.fn(),
  listMyPaymentHistory: vi.fn(),
  getMySettlement: vi.fn(),
  listMyApprovedRequests: vi.fn(),
  chooseSettlementOption: vi.fn(),
  confirmDeferral: vi.fn(),
  payWithWallet: vi.fn(),
  startCardPayment: vi.fn(),
  confirmCardPayment: vi.fn(),
  recordUnfinishedCardPayment: vi.fn(),
}));
vi.mock('../src/pages/myExtraHours/checkoutRedirect', () => ({
  goToCheckout: vi.fn(),
  rememberCheckout: vi.fn(),
  readCheckout: vi.fn(() => null),
  forgetCheckout: vi.fn(),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const PAID_ID = '64b0000000000000000000d1';
const DEFERRED_ID = '64b0000000000000000000d2';
const REQUEST_ID = '64b0000000000000000000a1';

const request = {
  id: REQUEST_ID,
  term: { academicYear: '2026/2027', season: 'Winter' },
  courses: [
    {
      courseCode: 'HUMA 201',
      courseName: 'Humanities II',
      hours: 2,
      isRepeat: false,
      subtotal: 1600,
    },
    { courseCode: 'CSEN 601', courseName: null, hours: 1, isRepeat: true, subtotal: 800 },
  ],
  totalHours: 3,
};

const receipt = () => ({
  id: PAID_ID,
  kind: 'payment_receipt',
  title: 'Payment receipt',
  status: 'paid',
  option: 'pay_now',
  amount: 2400,
  student: { fullName: 'Tarek Wael', studentId: '52-1234' },
  request,
  payment: {
    method: 'gateway',
    transactionRef: 'pi_3Ub8x2LkQ1abcdEF',
    paidAt: '2026-11-13T18:00:00.000Z',
  },
  deferral: null,
});

const confirmation = () => ({
  id: DEFERRED_ID,
  kind: 'deferred_payment_confirmation',
  title: 'Deferred-payment confirmation',
  status: 'deferred',
  option: 'next_installment',
  amount: 2400,
  student: { fullName: 'Tarek Wael', studentId: '52-1234' },
  request,
  payment: null,
  deferral: {
    deferredChargeRef: 'DEF-0A1B2C3D4E5F',
    installment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
    amountDue: 2400,
    confirmedAt: '2026-11-10T09:30:00.000Z',
  },
});

const renderAt = (path) =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/extra-hours-payments" element={<PaymentHistoryPage />} />
          <Route path="/extra-hours-payments/:recordId" element={<ReceiptPage />} />
          <Route path="/extra-hours-settlement/:id" element={<SettlementPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Receipt page (REQ-094)', () => {
  it('shows a payment receipt with the payment method and transaction reference', async () => {
    getMyRecordDocument.mockResolvedValue(receipt());
    renderAt(`/extra-hours-payments/${PAID_ID}`);

    expect(await screen.findByRole('heading', { name: 'Payment receipt' })).toBeTruthy();
    expect(getMyRecordDocument).toHaveBeenCalledWith(PAID_ID);
    expect(screen.getByText('Card (online)')).toBeTruthy();
    expect(screen.getByText('pi_3Ub8x2LkQ1abcdEF')).toBeTruthy();
    expect(screen.getByText('Amount paid')).toBeTruthy();
    expect(screen.getByText('Tarek Wael (52-1234)')).toBeTruthy();
    expect(screen.getByText('HUMA 201')).toBeTruthy();
    expect(screen.getByText('Humanities II')).toBeTruthy();
    expect(screen.queryByText(/not a payment receipt/i)).toBeNull();
  });

  it('shows a deferred-payment confirmation that is never called a paid receipt', async () => {
    getMyRecordDocument.mockResolvedValue(confirmation());
    renderAt(`/extra-hours-payments/${DEFERRED_ID}`);

    expect(
      await screen.findByRole('heading', { name: 'Deferred-payment confirmation' }),
    ).toBeTruthy();
    // said once, in the header line (no separate info box repeating it)
    expect(screen.getByText(/so this is not a payment receipt\.$/)).toBeTruthy();
    expect(screen.queryByText('This is not a payment receipt')).toBeNull();
    expect(screen.getByText('Spring 2027 installment')).toBeTruthy();
    expect(screen.getByText('Amount due')).toBeTruthy();
    expect(screen.getByText('Confirmed on')).toBeTruthy();
    expect(screen.getByText('DEF-0A1B2C3D4E5F')).toBeTruthy();
    expect(screen.queryByText('Amount paid')).toBeNull();
    expect(screen.queryByText('Transaction reference')).toBeNull();
  });

  it('downloads the PDF and says so', async () => {
    getMyRecordDocument.mockResolvedValue(receipt());
    downloadMyRecordPdf.mockResolvedValue();
    renderAt(`/extra-hours-payments/${PAID_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(downloadMyRecordPdf).toHaveBeenCalledWith(expect.objectContaining({ id: PAID_ID })),
    );
    expect(await screen.findByText('Receipt downloaded.')).toBeTruthy();
  });

  it('explains a failed download', async () => {
    getMyRecordDocument.mockResolvedValue(confirmation());
    downloadMyRecordPdf.mockRejectedValue({
      response: { data: { message: 'Could not reach the server' } },
    });
    renderAt(`/extra-hours-payments/${DEFERRED_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    expect(
      await screen.findByText('Could not download the PDF. Could not reach the server'),
    ).toBeTruthy();
  });

  it('shows the error with a retry when there is no document', async () => {
    getMyRecordDocument.mockRejectedValueOnce({
      response: {
        data: {
          message: 'No payment receipt or deferred-payment confirmation was found for this record',
        },
      },
    });
    getMyRecordDocument.mockResolvedValueOnce(receipt());
    renderAt(`/extra-hours-payments/${PAID_ID}`);

    expect(
      await screen.findByText(/No payment receipt or deferred-payment confirmation/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByRole('heading', { name: 'Payment receipt' })).toBeTruthy();
  });

  it.each([404, 400])(
    'says there is no document (%s) and offers payment history instead of a retry',
    async (status) => {
      getMyRecordDocument.mockRejectedValue({ response: { status, data: { message: 'x' } } });
      listMyPaymentHistory.mockResolvedValue({
        items: [],
        meta: { page: 1, limit: 10, total: 0, pages: 0 },
      });
      renderAt(`/extra-hours-payments/${PAID_ID}`);

      expect(await screen.findByRole('heading', { name: 'Document not found' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /retry|try again/i })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Go to payment history' }));
      await waitFor(() => expect(listMyPaymentHistory).toHaveBeenCalled());
    },
  );
});

describe('PDF file name (REQ-094)', () => {
  it('uses the name the server sends and falls back when there is none', async () => {
    const { fileNameFromDisposition } = await vi.importActual('../src/api/myExtraHours');
    expect(
      fileNameFromDisposition('attachment; filename="receipt-WAL-3F9A1C2B7D4E.pdf"', 'receipt.pdf'),
    ).toBe('receipt-WAL-3F9A1C2B7D4E.pdf');
    expect(fileNameFromDisposition(undefined, 'receipt.pdf')).toBe('receipt.pdf');
  });
});

describe('Opening a receipt or confirmation (REQ-094)', () => {
  const row = (overrides) => ({
    createdAt: '2026-11-13T18:00:00.000Z',
    option: 'pay_now',
    method: 'gateway',
    amount: 2400,
    transactionRef: null,
    deferredChargeRef: null,
    installment: null,
    paidAt: null,
    reversal: null,
    request: { _id: REQUEST_ID, courseCodes: ['HUMA 201'], term: request.term },
    ...overrides,
  });

  it('offers a receipt for a payment, a confirmation for a deferral, and nothing for a failed attempt', async () => {
    listMyPaymentHistory.mockResolvedValue({
      items: [
        row({ _id: PAID_ID, status: 'paid', transactionRef: 'pi_paid' }),
        row({
          _id: DEFERRED_ID,
          status: 'deferred',
          option: 'next_installment',
          method: null,
          deferredChargeRef: 'DEF-1',
        }),
        row({ _id: '64b0000000000000000000d3', status: 'failed', transactionRef: 'pi_failed' }),
      ],
      meta: { page: 1, limit: 20, total: 3, pages: 1 },
    });
    getMyRecordDocument.mockResolvedValue(confirmation());
    renderAt('/extra-hours-payments');

    expect(await screen.findByRole('button', { name: 'View receipt' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /View (receipt|confirmation)/ })).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'View confirmation' }));
    expect(
      await screen.findByRole('heading', { name: 'Deferred-payment confirmation' }),
    ).toBeTruthy();
    expect(getMyRecordDocument).toHaveBeenCalledWith(DEFERRED_ID);
  });

  it('shows each course with its name, and the codes alone from an older reply', async () => {
    listMyPaymentHistory.mockResolvedValue({
      items: [
        row({
          _id: PAID_ID,
          status: 'paid',
          request: {
            _id: REQUEST_ID,
            courseCodes: ['HUMA 201', 'CSEN 601'],
            courses: [
              { courseCode: 'HUMA 201', courseName: 'Humanities II' },
              { courseCode: 'CSEN 601', courseName: null },
            ],
            term: request.term,
          },
        }),
        row({ _id: DEFERRED_ID, status: 'deferred', option: 'next_installment', method: null }),
      ],
      meta: { page: 1, limit: 20, total: 2, pages: 1 },
    });
    renderAt('/extra-hours-payments');

    expect(await screen.findByText('Humanities II')).toBeTruthy();
    expect(screen.getByText('CSEN 601')).toBeTruthy();
    // the second row has only courseCodes: its code still shows
    expect(screen.getAllByText('HUMA 201')).toHaveLength(2);
  });

  it('opens the receipt from the settled card of the settlement page', async () => {
    getMySettlement.mockResolvedValue({
      id: REQUEST_ID,
      term: request.term,
      courses: request.courses.map((c) => ({ ...c, rate: 800 })),
      totalHours: 3,
      totalCost: 2400,
      decidedAt: '2026-10-03T10:00:00.000Z',
      responseNote: '',
      settlement: { status: 'paid', option: 'pay_now', method: 'gateway' },
      canChooseOption: false,
      canConfirmDeferral: false,
      canPay: false,
      nextInstallment: null,
      payment: null,
      record: {
        id: PAID_ID,
        status: 'paid',
        method: 'gateway',
        amount: 2400,
        paidAt: '2026-11-13T18:00:00.000Z',
        transactionRef: 'pi_3Ub8x2LkQ1abcdEF',
        deferredChargeRef: null,
        installment: null,
        createdAt: '2026-11-13T18:00:00.000Z',
      },
    });
    getMyRecordDocument.mockResolvedValue(receipt());
    renderAt(`/extra-hours-settlement/${REQUEST_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'View receipt' }));
    expect(await screen.findByRole('heading', { name: 'Payment receipt' })).toBeTruthy();
    expect(getMyRecordDocument).toHaveBeenCalledWith(PAID_ID);
  });

  // REQ-102: after a refund the settled card says so, with the reason, and still opens the receipt
  it('shows a refunded payment on the settled card with its reason', async () => {
    getMySettlement.mockResolvedValue({
      id: REQUEST_ID,
      term: request.term,
      courses: request.courses.map((c) => ({ ...c, rate: 800 })),
      totalHours: 3,
      totalCost: 2400,
      decidedAt: '2026-10-03T10:00:00.000Z',
      responseNote: '',
      settlement: { status: 'refunded', option: 'pay_now', method: 'wallet' },
      canChooseOption: false,
      canConfirmDeferral: false,
      canPay: false,
      nextInstallment: null,
      payment: null,
      record: {
        id: PAID_ID,
        status: 'refunded',
        method: 'wallet',
        amount: 2400,
        paidAt: '2026-11-13T18:00:00.000Z',
        transactionRef: 'WAL-1',
        deferredChargeRef: null,
        installment: null,
        createdAt: '2026-11-13T18:00:00.000Z',
        reversal: { at: '2026-11-20T10:00:00.000Z', reason: 'Course dropped' },
      },
    });
    renderAt(`/extra-hours-settlement/${REQUEST_ID}`);

    expect(await screen.findByText('Refunded payment')).toBeTruthy();
    expect(
      screen.getByText(/was refunded to your wallet. These extra hours are no longer active/),
    ).toBeTruthy();
    expect(screen.getByText('Course dropped')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View receipt' })).toBeTruthy();
  });
});
