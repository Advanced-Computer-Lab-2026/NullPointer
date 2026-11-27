import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import ApprovedExtraHoursPage from '../src/pages/myExtraHours/ApprovedExtraHoursPage';
import SettlementPage from '../src/pages/myExtraHours/SettlementPage';
import PaymentHistoryPage from '../src/pages/myExtraHours/PaymentHistoryPage';
import {
  chooseSettlementOption,
  confirmCardPayment,
  confirmDeferral,
  getMySettlement,
  listMyApprovedRequests,
  listMyPaymentHistory,
  payWithWallet,
  recordUnfinishedCardPayment,
  startCardPayment,
} from '../src/api/myExtraHours';
import {
  forgetCheckout,
  goToCheckout,
  readCheckout,
  rememberCheckout,
} from '../src/pages/myExtraHours/checkoutRedirect';

// REQ-090 (choose pay now or next installment), REQ-091 (pay now) and REQ-092 (confirm the next installment),
// student pages.
vi.mock('../src/api/myExtraHours', () => ({
  listMyApprovedRequests: vi.fn(),
  getMySettlement: vi.fn(),
  chooseSettlementOption: vi.fn(),
  confirmDeferral: vi.fn(),
  payWithWallet: vi.fn(),
  startCardPayment: vi.fn(),
  confirmCardPayment: vi.fn(),
  recordUnfinishedCardPayment: vi.fn(),
  listMyPaymentHistory: vi.fn(),
}));
vi.mock('../src/pages/myExtraHours/checkoutRedirect', () => ({
  goToCheckout: vi.fn(),
  rememberCheckout: vi.fn(),
  readCheckout: vi.fn(),
  forgetCheckout: vi.fn(),
}));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const ID = '64b0000000000000000000a1';

const settlementView = (overrides = {}) => ({
  id: ID,
  term: { academicYear: '2026/2027', season: 'Winter' },
  courses: [
    {
      courseCode: 'CSEN 601',
      courseName: 'Operating Systems',
      hours: 4,
      isRepeat: false,
      rate: 800,
      subtotal: 3200,
    },
    // no catalogue name: only the code shows
    {
      courseCode: 'DMET 502',
      courseName: null,
      hours: 2,
      isRepeat: true,
      rate: 1000,
      subtotal: 2000,
    },
  ],
  totalHours: 6,
  totalCost: 5200,
  decidedAt: '2026-11-01T10:00:00.000Z',
  responseNote: 'Approved for graduation',
  settlement: { status: 'awaiting_payment_choice', option: null, method: null },
  canChooseOption: true,
  canConfirmDeferral: false,
  nextInstallment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
  record: null,
  ...overrides,
});

const deferredView = () =>
  settlementView({
    settlement: {
      status: 'deferred_to_next_installment',
      option: 'next_installment',
      method: null,
    },
    canChooseOption: false,
    canConfirmDeferral: false,
    nextInstallment: null,
    record: {
      id: 'r1',
      status: 'deferred',
      amount: 5200,
      deferredChargeRef: 'DEF-ABC123DEF456',
      transactionRef: null,
      installment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00.000Z' },
      createdAt: '2026-11-12T10:00:00.000Z',
    },
  });

const renderAt = (path) =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/extra-hours-settlement" element={<ApprovedExtraHoursPage />} />
          <Route path="/extra-hours-settlement/:id" element={<SettlementPage />} />
          <Route path="/extra-hours-payments" element={<p>Payment history page</p>} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  readCheckout.mockReturnValue(null);
});

describe('Settle extra hours list (REQ-090)', () => {
  it('lists approved requests with their status and opens one on click', async () => {
    listMyApprovedRequests.mockResolvedValue({
      items: [settlementView()],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    getMySettlement.mockResolvedValue(settlementView());
    renderAt('/extra-hours-settlement');

    // the codes only, to keep the rows one line tall; the settlement page names each course
    expect(await screen.findByText('CSEN 601, DMET 502')).toBeTruthy();
    expect(screen.queryByText('Operating Systems')).toBeNull();
    expect(screen.getByText('EGP 5,200.00')).toBeTruthy();
    expect(screen.getByText('Awaiting payment choice')).toBeTruthy();

    fireEvent.click(screen.getByText('CSEN 601, DMET 502'));
    expect(await screen.findByText('How do you want to pay?')).toBeTruthy();
    expect(screen.getByText('Operating Systems')).toBeTruthy();
    expect(getMySettlement).toHaveBeenCalledWith(ID);
  });

  it('explains what to expect when nothing is approved yet', async () => {
    listMyApprovedRequests.mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderAt('/extra-hours-settlement');
    expect(await screen.findByText('No approved extra hours')).toBeTruthy();
  });

  it('shows an error with a retry when the list cannot load', async () => {
    listMyApprovedRequests.mockRejectedValueOnce({
      response: { data: { message: 'Server down' } },
    });
    listMyApprovedRequests.mockResolvedValueOnce({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    renderAt('/extra-hours-settlement');
    expect(await screen.findByText('Server down')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByText('No approved extra hours')).toBeTruthy();
  });
});

describe('Settlement page (REQ-090, 092)', () => {
  it('shows the approved courses, hours, prices, subtotals and total', async () => {
    getMySettlement.mockResolvedValue(settlementView());
    renderAt(`/extra-hours-settlement/${ID}`);
    expect(await screen.findByText('Approved request')).toBeTruthy();
    expect(screen.getByText('DMET 502')).toBeTruthy();
    expect(screen.getByText('Operating Systems')).toBeTruthy();
    expect(screen.getByText('Repeated')).toBeTruthy();
    expect(screen.getByText('EGP 3,200.00')).toBeTruthy();
    // the totals are in the header, not repeated in the section
    expect(
      screen.getByText(
        '6 approved extra hours for 2026/2027 Winter, EGP 5,200.00. Choose how to pay for them.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Total extra hours')).toBeNull();
    expect(screen.queryByText('Total cost')).toBeNull();
    expect(screen.getByText('Approved for graduation')).toBeTruthy();
    // the stepper sits under the header, without a "Progress" section title
    expect(screen.queryByText('Progress')).toBeNull();
  });

  it('saves the chosen option and keeps the request awaiting a choice (REQ-090)', async () => {
    getMySettlement.mockResolvedValueOnce(settlementView());
    getMySettlement.mockResolvedValueOnce(
      settlementView({
        settlement: { status: 'awaiting_payment_choice', option: 'next_installment', method: null },
        canConfirmDeferral: true,
      }),
    );
    chooseSettlementOption.mockResolvedValue({});
    renderAt(`/extra-hours-settlement/${ID}`);

    const save = await screen.findByRole('button', { name: 'Save choice' });
    expect(save).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('radio', { name: /Add to my next installment/ }));
    fireEvent.click(save);

    await waitFor(() =>
      expect(chooseSettlementOption).toHaveBeenCalledWith(ID, 'next_installment'),
    );
    expect(await screen.findByText(/Choice saved/)).toBeTruthy();
    expect(await screen.findByText('Spring 2027 installment')).toBeTruthy();
    expect(screen.getByText('1 Feb 2027')).toBeTruthy();
  });

  it('shows the server reason when the choice cannot be saved', async () => {
    getMySettlement.mockResolvedValue(settlementView());
    chooseSettlementOption.mockRejectedValue({
      response: { data: { message: 'This request was already added to your next installment' } },
    });
    renderAt(`/extra-hours-settlement/${ID}`);

    fireEvent.click(await screen.findByRole('radio', { name: /Pay now/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save choice' }));
    expect(
      await screen.findByText(/Could not save your choice. This request was already added/),
    ).toBeTruthy();
  });

  it('confirms the deferral after a dialog that states the consequences (REQ-092)', async () => {
    getMySettlement.mockResolvedValueOnce(
      settlementView({
        settlement: { status: 'awaiting_payment_choice', option: 'next_installment', method: null },
        canConfirmDeferral: true,
      }),
    );
    getMySettlement.mockResolvedValueOnce(deferredView());
    confirmDeferral.mockResolvedValue({});
    renderAt(`/extra-hours-settlement/${ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm deferral' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Spring 2027 installment, due 1 Feb 2027/)).toBeTruthy();
    expect(within(dialog).getByText(/cannot change this choice afterwards/)).toBeTruthy();
    expect(confirmDeferral).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm deferral' }));
    await waitFor(() => expect(confirmDeferral).toHaveBeenCalledWith(ID));
    expect(await screen.findByText(/Your extra hours are now active/)).toBeTruthy();
    expect(await screen.findByText('DEF-ABC123DEF456')).toBeTruthy();
    expect(screen.getByText(/not a payment receipt/)).toBeTruthy();
  });

  it('lets the student cancel the deferral dialog without deferring', async () => {
    getMySettlement.mockResolvedValue(
      settlementView({
        settlement: { status: 'awaiting_payment_choice', option: 'next_installment', method: null },
        canConfirmDeferral: true,
      }),
    );
    renderAt(`/extra-hours-settlement/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm deferral' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(confirmDeferral).not.toHaveBeenCalled();
  });

  it('shows no choice once the request is deferred', async () => {
    getMySettlement.mockResolvedValue(deferredView());
    renderAt(`/extra-hours-settlement/${ID}`);
    expect(await screen.findByText('Deferred charge')).toBeTruthy();
    expect(screen.queryByText('How do you want to pay?')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm deferral' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View payment history' }));
    expect(await screen.findByText('Payment history page')).toBeTruthy();
  });

  it('shows a paid request as a payment, never as a deferred charge', async () => {
    getMySettlement.mockResolvedValue(
      settlementView({
        settlement: { status: 'paid', option: 'pay_now', method: 'wallet' },
        canChooseOption: false,
        canConfirmDeferral: false,
        nextInstallment: null,
        record: {
          id: 'r2',
          status: 'paid',
          method: 'wallet',
          amount: 5200,
          deferredChargeRef: null,
          transactionRef: 'WAL-SEED-0001',
          installment: null,
          paidAt: '2026-11-10T09:00:00.000Z',
          createdAt: '2026-11-10T09:00:00.000Z',
        },
      }),
    );
    renderAt(`/extra-hours-settlement/${ID}`);
    expect(await screen.findByText('Payment')).toBeTruthy();
    expect(screen.getByText('Wallet')).toBeTruthy();
    expect(screen.getByText('WAL-SEED-0001')).toBeTruthy();
    expect(screen.getByText('Amount paid')).toBeTruthy();
    expect(screen.queryByText('Deferred charge')).toBeNull();
    expect(screen.queryByText(/due with your next installment/i)).toBeNull();
    expect(screen.queryByText('Amount due')).toBeNull();
  });

  it('shows an error with a retry when the request cannot load', async () => {
    getMySettlement.mockRejectedValueOnce({
      response: { data: { message: 'This approved extra-hours request was not found' } },
    });
    getMySettlement.mockResolvedValueOnce(settlementView());
    renderAt(`/extra-hours-settlement/${ID}`);
    expect(await screen.findByText('This approved extra-hours request was not found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByText('How do you want to pay?')).toBeTruthy();
  });
});

// "Pay now" saved: the page offers the wallet and the card (REQ-091).
const payNowView = (payment = { walletBalance: 6000, cardAvailable: true }) =>
  settlementView({
    settlement: { status: 'awaiting_payment_choice', option: 'pay_now', method: null },
    canPay: true,
    payment,
  });

const paidView = (method, transactionRef) =>
  settlementView({
    settlement: { status: 'paid', option: 'pay_now', method },
    canChooseOption: false,
    canPay: false,
    payment: null,
    nextInstallment: null,
    record: {
      id: 'r2',
      status: 'paid',
      method,
      amount: 5200,
      transactionRef,
      deferredChargeRef: null,
      installment: null,
      paidAt: '2026-11-13T10:00:00.000Z',
      createdAt: '2026-11-13T10:00:00.000Z',
    },
  });

describe('Pay now (REQ-091)', () => {
  it('shows the amount and my wallet balance, and pays from the wallet after a confirmation', async () => {
    getMySettlement.mockResolvedValueOnce(payNowView());
    getMySettlement.mockResolvedValueOnce(paidView('wallet', 'WAL-ABCDEF123456'));
    payWithWallet.mockResolvedValue({});
    renderAt(`/extra-hours-settlement/${ID}`);

    expect(await screen.findByText('Amount to pay')).toBeTruthy();
    expect(screen.getByText('EGP 6,000.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pay from wallet' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/leaving EGP 800.00/)).toBeTruthy();
    expect(payWithWallet).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay from wallet' }));
    await waitFor(() => expect(payWithWallet).toHaveBeenCalledWith(ID));
    expect(await screen.findByText(/Paid from your wallet/)).toBeTruthy();
    expect(await screen.findByText('WAL-ABCDEF123456')).toBeTruthy();
    expect(screen.getByText(/Nothing more is due/)).toBeTruthy();
    expect(screen.queryByText(/not a payment receipt/)).toBeNull();
  });

  it('does not offer the wallet when the balance does not cover the whole amount', async () => {
    getMySettlement.mockResolvedValue(payNowView({ walletBalance: 1000, cardAvailable: true }));
    renderAt(`/extra-hours-settlement/${ID}`);
    const wallet = await screen.findByRole('button', { name: 'Pay from wallet' });
    expect(wallet).toHaveProperty('disabled', true);
    expect(screen.getByText(/cannot be split/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pay with card' })).toHaveProperty('disabled', false);
  });

  it('says when card payment is not set up', async () => {
    getMySettlement.mockResolvedValue(payNowView({ walletBalance: 6000, cardAvailable: false }));
    renderAt(`/extra-hours-settlement/${ID}`);
    const card = await screen.findByRole('button', { name: 'Pay with card' });
    expect(card).toHaveProperty('disabled', true);
    expect(screen.getByText(/Card payment is not set up yet/)).toBeTruthy();
  });

  it('sends me to the payment gateway after a confirmation and remembers the session', async () => {
    getMySettlement.mockResolvedValue(payNowView());
    startCardPayment.mockResolvedValue({
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
      sessionId: 'cs_test_1',
    });
    renderAt(`/extra-hours-settlement/${ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Pay with card' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue to payment' }));
    await waitFor(() =>
      expect(goToCheckout).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1'),
    );
    expect(startCardPayment).toHaveBeenCalledWith(ID);
    expect(rememberCheckout).toHaveBeenCalledWith(ID, 'cs_test_1');
  });

  it('shows the reason when the card payment cannot be opened', async () => {
    getMySettlement.mockResolvedValue(payNowView());
    startCardPayment.mockRejectedValue({
      response: {
        data: { message: 'Could not reach the payment gateway. Nothing was charged. Try again' },
      },
    });
    renderAt(`/extra-hours-settlement/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Pay with card' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue to payment' }));
    expect(
      await screen.findByText(/Could not open the card payment. Could not reach/),
    ).toBeTruthy();
    expect(goToCheckout).not.toHaveBeenCalled();
  });

  it('confirms the card payment when the gateway sends me back', async () => {
    getMySettlement.mockResolvedValueOnce(payNowView());
    getMySettlement.mockResolvedValue(paidView('gateway', 'pi_3Abc123'));
    confirmCardPayment.mockResolvedValue({});
    renderAt(`/extra-hours-settlement/${ID}?payment=done&session_id=cs_test_a1B2`);

    await waitFor(() => expect(confirmCardPayment).toHaveBeenCalledWith(ID, 'cs_test_a1B2'));
    expect(confirmCardPayment).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Payment received/)).toBeTruthy();
    expect(await screen.findByText('pi_3Abc123')).toBeTruthy();
    expect(screen.getByText('Card (online)')).toBeTruthy();
  });

  it('shows why a returned card payment was not recorded', async () => {
    getMySettlement.mockResolvedValue(payNowView());
    confirmCardPayment.mockRejectedValue({
      response: { data: { message: 'The card payment was not completed. Nothing was charged' } },
    });
    renderAt(`/extra-hours-settlement/${ID}?payment=done&session_id=cs_test_a1B2`);
    expect(
      await screen.findByText(
        /Your card payment was not recorded. The card payment was not completed/,
      ),
    ).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Pay with card' })).toBeTruthy();
  });

  it('never says "not recorded" when the card was charged but the request was already settled', async () => {
    getMySettlement.mockResolvedValue(paidView('wallet', 'WAL-ABCDEF123456'));
    const message =
      'This request was already settled before your card payment finished. Your payment of EGP 5,200.00 ' +
      'was recorded (reference pi_3Abc123); ask the finance office for a refund';
    confirmCardPayment.mockRejectedValue({
      response: {
        data: { message, details: { cardCharged: true, transactionRef: 'pi_3Abc123' } },
      },
    });
    renderAt(`/extra-hours-settlement/${ID}?payment=done&session_id=cs_test_a1B2`);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText(/was not recorded/)).toBeNull();
  });

  it('says nothing was charged when I cancel on the gateway page', async () => {
    getMySettlement.mockResolvedValue(payNowView());
    renderAt(`/extra-hours-settlement/${ID}?payment=cancelled`);
    expect(await screen.findByText(/Card payment cancelled. Nothing was charged/)).toBeTruthy();
    expect(confirmCardPayment).not.toHaveBeenCalled();
  });
});

describe('Retry a failed or cancelled card payment (REQ-093)', () => {
  const withAttempt = (lastAttempt) =>
    payNowView({ walletBalance: 0, cardAvailable: true, lastAttempt });

  it('records a declined card when I come back, and says why', async () => {
    readCheckout.mockReturnValue('cs_test_a1B2');
    getMySettlement.mockResolvedValueOnce(payNowView());
    const failed = {
      status: 'failed',
      reason: 'Your card was declined.',
      at: '2026-11-13T18:00:00.000Z',
    };
    getMySettlement.mockResolvedValue(withAttempt(failed));
    recordUnfinishedCardPayment.mockResolvedValue(withAttempt(failed));
    renderAt(`/extra-hours-settlement/${ID}?payment=cancelled`);

    await waitFor(() =>
      expect(recordUnfinishedCardPayment).toHaveBeenCalledWith(ID, 'cs_test_a1B2'),
    );
    expect(recordUnfinishedCardPayment).toHaveBeenCalledTimes(1);
    expect(forgetCheckout).toHaveBeenCalledWith(ID);
    expect(
      await screen.findByText(
        'Your card payment did not go through: Your card was declined. Nothing was charged.',
      ),
    ).toBeTruthy();
    expect(await screen.findByText('Your last card payment did not go through')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry card payment' })).toBeTruthy();
  });

  it('records leaving the gateway page as cancelled', async () => {
    readCheckout.mockReturnValue('cs_test_a1B2');
    const cancelled = { status: 'cancelled', reason: null, at: '2026-11-13T18:00:00.000Z' };
    getMySettlement.mockResolvedValue(withAttempt(cancelled));
    recordUnfinishedCardPayment.mockResolvedValue(withAttempt(cancelled));
    renderAt(`/extra-hours-settlement/${ID}?payment=cancelled`);

    expect(await screen.findByText(/Card payment cancelled. Nothing was charged/)).toBeTruthy();
    expect(await screen.findByText('You cancelled your last card payment')).toBeTruthy();
  });

  it('says it was paid when the gateway reports the payment after all', async () => {
    readCheckout.mockReturnValue('cs_test_a1B2');
    getMySettlement.mockResolvedValue(paidView('gateway', 'pi_3Abc123'));
    recordUnfinishedCardPayment.mockResolvedValue(paidView('gateway', 'pi_3Abc123'));
    renderAt(`/extra-hours-settlement/${ID}?payment=cancelled`);
    expect(await screen.findByText(/Payment received/)).toBeTruthy();
  });

  it('shows the reason when the attempt cannot be recorded', async () => {
    readCheckout.mockReturnValue('cs_test_a1B2');
    getMySettlement.mockResolvedValue(payNowView());
    recordUnfinishedCardPayment.mockRejectedValue({
      response: { data: { message: 'This card payment does not belong to this request' } },
    });
    renderAt(`/extra-hours-settlement/${ID}?payment=cancelled`);
    expect(
      await screen.findByText(
        /Could not record the unfinished card payment. This card payment does not belong/,
      ),
    ).toBeTruthy();
  });

  it('retries with a new card payment from the last attempt', async () => {
    getMySettlement.mockResolvedValue(
      withAttempt({
        status: 'failed',
        reason: 'Your card was declined.',
        at: '2026-11-13T18:00:00.000Z',
      }),
    );
    startCardPayment.mockResolvedValue({
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_2',
      sessionId: 'cs_test_2',
    });
    renderAt(`/extra-hours-settlement/${ID}`);

    expect(await screen.findByText(/Your card was declined. Nothing was charged/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry card payment' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue to payment' }));
    await waitFor(() => expect(rememberCheckout).toHaveBeenCalledWith(ID, 'cs_test_2'));
    expect(goToCheckout).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_2');
  });
});

describe('Payment history shows why a card payment failed (REQ-093, 097)', () => {
  it('shows the gateway reason of a failed attempt in its details', async () => {
    listMyPaymentHistory.mockResolvedValue({
      items: [
        {
          _id: 'f1',
          createdAt: '2026-11-13T18:00:00.000Z',
          option: 'pay_now',
          method: 'gateway',
          amount: 5200,
          status: 'failed',
          transactionRef: 'pi_3Abc123',
          deferredChargeRef: null,
          installment: null,
          paidAt: null,
          failureReason: 'Your card was declined.',
          reversal: null,
          request: { _id: ID, courseCodes: ['CSEN 601'], term: null },
        },
      ],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    render(
      <NotifyProvider>
        <MemoryRouter initialEntries={['/extra-hours-payments']}>
          <Routes>
            <Route path="/extra-hours-payments" element={<PaymentHistoryPage />} />
          </Routes>
        </MemoryRouter>
      </NotifyProvider>,
    );
    expect(await screen.findByText('Your card was declined.')).toBeTruthy();
    expect(screen.getByText('pi_3Abc123')).toBeTruthy();
  });
});
