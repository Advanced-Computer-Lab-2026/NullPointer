import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotifyProvider } from '../src/ui';
import ApprovedExtraHoursPage from '../src/pages/myExtraHours/ApprovedExtraHoursPage';
import SettlementPage from '../src/pages/myExtraHours/SettlementPage';
import {
  chooseSettlementOption,
  confirmDeferral,
  getMySettlement,
  listMyApprovedRequests,
} from '../src/api/myExtraHours';

// REQ-090 (choose pay now or next installment) and REQ-092 (confirm the next installment), student pages.
vi.mock('../src/api/myExtraHours', () => ({
  listMyApprovedRequests: vi.fn(),
  getMySettlement: vi.fn(),
  chooseSettlementOption: vi.fn(),
  confirmDeferral: vi.fn(),
  listMyPaymentHistory: vi.fn(),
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
    { courseCode: 'CSEN 601', hours: 4, isRepeat: false, rate: 800, subtotal: 3200 },
    { courseCode: 'DMET 502', hours: 2, isRepeat: true, rate: 1000, subtotal: 2000 },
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
});

describe('Settle extra hours list (REQ-090)', () => {
  it('lists approved requests with their status and opens one on click', async () => {
    listMyApprovedRequests.mockResolvedValue({
      items: [settlementView()],
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    getMySettlement.mockResolvedValue(settlementView());
    renderAt('/extra-hours-settlement');

    expect(await screen.findByText('CSEN 601, DMET 502')).toBeTruthy();
    expect(screen.getByText('EGP 5,200.00')).toBeTruthy();
    expect(screen.getByText('Awaiting payment choice')).toBeTruthy();

    fireEvent.click(screen.getByText('CSEN 601, DMET 502'));
    expect(await screen.findByText('How do you want to pay?')).toBeTruthy();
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
    expect(screen.getByText('Repeated')).toBeTruthy();
    expect(screen.getByText('EGP 3,200.00')).toBeTruthy();
    expect(screen.getAllByText('EGP 5,200.00').length).toBeGreaterThan(0);
    expect(screen.getByText('Approved for graduation')).toBeTruthy();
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
