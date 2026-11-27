import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import ReversalsPage from '../src/pages/extraHoursReversals/ReversalsPage';
import ReversalDetailsPage from '../src/pages/extraHoursReversals/ReversalDetailsPage';
import ReceiptPage from '../src/pages/myExtraHours/ReceiptPage';
import PaymentHistoryPage from '../src/pages/myExtraHours/PaymentHistoryPage';
import SettlementPage from '../src/pages/myExtraHours/SettlementPage';
import {
  approveCancellation,
  getCancellationRequest,
  listCancellationRequests,
  rejectCancellation,
} from '../src/api/extraHoursReversals';
import {
  getMyRecordDocument,
  getMySettlement,
  listMyPaymentHistory,
  requestCancellation,
  withdrawCancellation,
} from '../src/api/myExtraHours';

// REQ-102 (option two): the advising student asks to cancel paid or deferred extra hours with a reason (and may
// withdraw it); the Coordinator or Administrator approves it (refund or removed charge) or rejects it with a note.
vi.mock('../src/api/extraHoursReversals', () => ({
  listCancellationRequests: vi.fn(),
  getCancellationRequest: vi.fn(),
  approveCancellation: vi.fn(),
  rejectCancellation: vi.fn(),
}));
vi.mock('../src/api/myExtraHours', () => ({
  getMyRecordDocument: vi.fn(),
  downloadMyRecordPdf: vi.fn(),
  listMyPaymentHistory: vi.fn(),
  getMySettlement: vi.fn(),
  chooseSettlementOption: vi.fn(),
  confirmDeferral: vi.fn(),
  payWithWallet: vi.fn(),
  startCardPayment: vi.fn(),
  confirmCardPayment: vi.fn(),
  recordUnfinishedCardPayment: vi.fn(),
  requestCancellation: vi.fn(),
  withdrawCancellation: vi.fn(),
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

const CANCEL_ID = '64b0000000000000000000c1';
const REQUEST_ID = '64b0000000000000000000a1';
const RECORD_ID = '64b0000000000000000000d1';
const REASON = 'I dropped HUMA 201';

const student = { id: 's1', fullName: 'Tarek Wael', studentId: '64-10001' };
const extraHours = (settlementStatus = 'paid') => ({
  id: REQUEST_ID,
  term: { academicYear: '2026/2027', season: 'Winter' },
  courses: [
    { courseCode: 'HUMA 201', courseName: 'Humanities II', hours: 2, isRepeat: false, subtotal: 1600 },
    { courseCode: 'CSEN 601', hours: 1, isRepeat: true, subtotal: 800 },
  ],
  totalHours: 3,
  totalCost: 2400,
  decidedAt: '2026-10-03T10:00:00.000Z',
  settlement: { status: settlementStatus, option: 'pay_now', method: 'wallet' },
});
const paidRecord = (extra = {}) => ({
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
  ...extra,
});

// One cancellation request as GET /api/extra-hours-reversals/:id returns it.
const cancellationRequest = (extra = {}) => ({
  id: CANCEL_ID,
  status: 'pending',
  reason: REASON,
  createdAt: '2026-11-20T09:00:00.000Z',
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  history: [
    { action: 'requested', by: 'Tarek Wael', at: '2026-11-20T09:00:00.000Z', note: REASON },
  ],
  student,
  request: extraHours(),
  record: paidRecord(),
  schedule: { status: 'draft', applied: false, courses: ['HUMA 201'] },
  action: 'refund',
  canDecide: true,
  ...extra,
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
          <Route path="/extra-hours-settlement/:id" element={<SettlementPage />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  // the API mocks have no default behaviour: drop any reply a previous test queued and did not use
  [
    getCancellationRequest,
    listCancellationRequests,
    approveCancellation,
    rejectCancellation,
    getMySettlement,
    requestCancellation,
    withdrawCancellation,
  ].forEach((mock) => mock.mockReset());
});

describe('Extra-hours cancellations list (REQ-102)', () => {
  it("lists the students' requests and opens one", async () => {
    listCancellationRequests.mockResolvedValue({
      items: [
        {
          id: CANCEL_ID,
          status: 'pending',
          reason: REASON,
          createdAt: '2026-11-20T09:00:00.000Z',
          student,
          term: extraHours().term,
          courseCodes: ['HUMA 201', 'CSEN 601'],
          totalCost: 2400,
          settlement: { status: 'paid' },
          action: 'refund',
        },
        {
          id: 'c2',
          status: 'rejected',
          reason: 'Other',
          createdAt: '2026-11-19T09:00:00.000Z',
          student,
          term: extraHours().term,
          courseCodes: ['CSEN 501'],
          totalCost: 800,
          settlement: { status: 'deferred_to_next_installment' },
          action: 'cancel_charge',
        },
      ],
      meta: { page: 1, limit: 20, total: 2, pages: 1 },
    });
    getCancellationRequest.mockResolvedValue(cancellationRequest());
    renderAt('/extra-hours-refunds');

    expect(await screen.findByText('HUMA 201, CSEN 601')).toBeTruthy();
    expect(screen.getByText('Refund to wallet')).toBeTruthy();
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('HUMA 201, CSEN 601'));
    expect(
      await screen.findByRole('heading', { name: 'Tarek Wael - cancellation request' }),
    ).toBeTruthy();
    expect(getCancellationRequest).toHaveBeenCalledWith(CANCEL_ID);
  });

  it('shows the error with a retry, then the empty state', async () => {
    listCancellationRequests.mockRejectedValueOnce({
      response: { data: { message: 'Could not reach the server' } },
    });
    listCancellationRequests.mockResolvedValueOnce({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderAt('/extra-hours-refunds');

    expect(await screen.findByText(/Could not reach the server/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByText('No cancellation requests')).toBeTruthy();
  });
});

describe('Deciding one cancellation request (REQ-102)', () => {
  it("shows the student's reason, then approves it with what happens and the reloaded result", async () => {
    getCancellationRequest.mockResolvedValueOnce(cancellationRequest());
    getCancellationRequest.mockResolvedValueOnce(
      cancellationRequest({
        status: 'approved',
        decidedBy: 'Karim Coordinator',
        decidedAt: '2026-11-21T10:00:00.000Z',
        decisionNote: 'Approved by the finance office',
        request: extraHours('refunded'),
        record: paidRecord({ status: 'refunded' }),
        action: null,
        canDecide: false,
      }),
    );
    approveCancellation.mockResolvedValue({ removedCourses: ['HUMA 201'] });
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);

    // the reason shows in the request details and in the history
    expect((await screen.findAllByText(REASON)).length).toBe(2);
    // each course named under its code; CSEN 601 has no name, so only its code shows
    expect(screen.getByText('Humanities II')).toBeTruthy();
    expect(screen.getByText('CSEN 601')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve and refund' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve this cancellation' });
    expect(within(dialog).getByText(/EGP 2,400.00 goes back to the student's wallet/)).toBeTruthy();
    expect(
      within(dialog).getByText(/HUMA 201 will be removed from the advising schedule/),
    ).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText(/Note for the student/), {
      target: { value: '  Approved by the finance office  ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(approveCancellation).toHaveBeenCalledWith(CANCEL_ID, 'Approved by the finance office'),
    );
    expect(
      await screen.findByText(
        "Approved. EGP 2,400.00 was refunded to the student's wallet. HUMA 201 removed from the advising schedule.",
      ),
    ).toBeTruthy();
    expect(await screen.findByText('Approved: refunded to the wallet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and refund' })).toBeNull();
  });

  it('approves without a note', async () => {
    getCancellationRequest.mockResolvedValue(cancellationRequest());
    approveCancellation.mockResolvedValue({ removedCourses: [] });
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve and refund' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(approveCancellation).toHaveBeenCalledWith(CANCEL_ID, undefined));
  });

  it('rejects only with a note, and the payment stays as it is', async () => {
    getCancellationRequest.mockResolvedValue(cancellationRequest());
    rejectCancellation.mockResolvedValue({});
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject this cancellation' });
    expect(within(dialog).getByText(/stays as it is/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Write why the cancellation is rejected.')).toBeTruthy();
    expect(rejectCancellation).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Note for the student/), {
      target: { value: 'The term already started' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(rejectCancellation).toHaveBeenCalledWith(CANCEL_ID, 'The term already started'),
    );
    expect(await screen.findByText('Rejected. The student was told why.')).toBeTruthy();
  });

  it('says a deferred charge is removed and a processed schedule is left alone', async () => {
    getCancellationRequest.mockResolvedValue(
      cancellationRequest({
        request: { ...extraHours('deferred_to_next_installment') },
        record: paidRecord({
          status: 'deferred',
          option: 'next_installment',
          method: null,
          transactionRef: null,
          deferredChargeRef: 'DEF-0A1B2C3D4E5F',
          installment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
        }),
        schedule: { status: 'processed', applied: true, courses: ['HUMA 201'] },
        action: 'cancel_charge',
      }),
    );
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Approve and remove charge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/removed from the student's next installment/)).toBeTruthy();
    expect(within(dialog).getByText(/already processed, so it is left as it is/)).toBeTruthy();
    expect(screen.getByText('DEF-0A1B2C3D4E5F')).toBeTruthy();
  });

  it('shows the server refusal in the dialog', async () => {
    getCancellationRequest.mockResolvedValue(cancellationRequest());
    approveCancellation.mockRejectedValue({
      response: { data: { message: 'This cancellation request was already withdrawn' } },
    });
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Approve and refund' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(
      await within(dialog).findByText('This cancellation request was already withdrawn'),
    ).toBeTruthy();
  });

  it('shows a decided or withdrawn request without the decision buttons', async () => {
    getCancellationRequest.mockResolvedValue(
      cancellationRequest({
        status: 'withdrawn',
        decidedAt: '2026-11-21T10:00:00.000Z',
        canDecide: false,
      }),
    );
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);
    expect(await screen.findByText('Withdrawn by the student')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
  });

  it('says a request that does not exist was not found, with a way back', async () => {
    getCancellationRequest.mockRejectedValue({ response: { status: 404, data: {} } });
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);
    expect(await screen.findByText('Request not found')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to extra-hours cancellations' })).toBeTruthy();
  });

  it('closes the dialog with Cancel and decides nothing', async () => {
    getCancellationRequest.mockResolvedValue(cancellationRequest());
    renderAt(`/extra-hours-refunds/${CANCEL_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(rejectCancellation).not.toHaveBeenCalled();
  });
});

// The settlement page of a paid request, with the student's cancellation state.
const settledPage = (extra = {}) => ({
  ...extraHours(),
  courses: extraHours().courses.map((c) => ({ ...c, rate: 800 })),
  responseNote: '',
  canChooseOption: false,
  canConfirmDeferral: false,
  canPay: false,
  nextInstallment: null,
  payment: null,
  record: paidRecord(),
  cancellation: null,
  canRequestCancellation: true,
  ...extra,
});

describe('The student asks to cancel (REQ-102)', () => {
  it('asks with a reason and says the Coordinator decides', async () => {
    getMySettlement.mockResolvedValueOnce(settledPage());
    getMySettlement.mockResolvedValueOnce(
      settledPage({
        canRequestCancellation: false,
        cancellation: {
          id: CANCEL_ID,
          status: 'pending',
          reason: REASON,
          createdAt: '2026-11-20T09:00:00.000Z',
        },
      }),
    );
    requestCancellation.mockResolvedValue({});
    renderAt(`/extra-hours-settlement/${REQUEST_ID}`);

    const ask = await screen.findByRole('button', { name: 'Request cancellation' });
    // what approving would do is said only in the dialog, not on the page before asking
    expect(screen.queryByText(/goes back to your wallet/)).toBeNull();
    fireEvent.click(ask);
    const dialog = await screen.findByRole('dialog', { name: 'Request cancellation' });
    expect(within(dialog).getByText(/EGP 2,400.00 goes back to your wallet/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(
      await within(dialog).findByText('Write why you want to cancel these extra hours.'),
    ).toBeTruthy();
    expect(requestCancellation).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: ` ${REASON} ` } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(requestCancellation).toHaveBeenCalledWith(REQUEST_ID, REASON));
    expect(
      await screen.findByText('Cancellation requested. You will be notified of the decision.'),
    ).toBeTruthy();
    expect(await screen.findByText('Cancellation requested')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Withdraw request' })).toBeTruthy();
  });

  it('withdraws a pending request after confirming', async () => {
    getMySettlement.mockResolvedValue(
      settledPage({
        canRequestCancellation: false,
        cancellation: {
          id: CANCEL_ID,
          status: 'pending',
          reason: REASON,
          createdAt: '2026-11-20T09:00:00.000Z',
        },
      }),
    );
    withdrawCancellation.mockResolvedValue({});
    renderAt(`/extra-hours-settlement/${REQUEST_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw request' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Withdraw your cancellation request?',
    });
    expect(withdrawCancellation).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => expect(withdrawCancellation).toHaveBeenCalledWith(REQUEST_ID));
    expect(
      await screen.findByText('Cancellation request withdrawn. Your extra hours stay as they are.'),
    ).toBeTruthy();
  });

  it('shows a rejection with the staff note and lets the student ask again', async () => {
    getMySettlement.mockResolvedValue(
      settledPage({
        cancellation: {
          id: CANCEL_ID,
          status: 'rejected',
          reason: REASON,
          createdAt: '2026-11-20T09:00:00.000Z',
          decidedAt: '2026-11-21T10:00:00.000Z',
          decisionNote: 'The term already started',
        },
      }),
    );
    renderAt(`/extra-hours-settlement/${REQUEST_ID}`);

    expect(await screen.findByText('Your cancellation request was rejected')).toBeTruthy();
    expect(screen.getByText(/The term already started/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Request cancellation' })).toBeTruthy();
  });

  it('offers nothing when the request cannot be cancelled', async () => {
    getMySettlement.mockResolvedValue(settledPage({ canRequestCancellation: false }));
    renderAt(`/extra-hours-settlement/${REQUEST_ID}`);
    expect(await screen.findByText('Payment')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Request cancellation' })).toBeNull();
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
