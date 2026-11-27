import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import WalletPage from '../src/pages/wallet/WalletPage';
import { NotifyProvider } from '../src/ui';
import { getMyWallet } from '../src/api/wallets';

// REQ-089: the advising student's wallet balance and history of refund credits and payment debits, with the
// amount, date, related request or payment and resulting balance.
vi.mock('../src/api/wallets', () => ({ getMyWallet: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const transaction = (n, extra = {}) => ({
  _id: `t${n}`,
  type: 'credit',
  amount: 100,
  balanceAfter: 100 * n,
  description: `Refund ${n}`,
  related: null,
  createdAt: '2026-11-13T18:00:00.000Z',
  ...extra,
});

function Where() {
  return <p>at {useLocation().pathname}</p>;
}

const renderPage = () =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={['/wallet']}>
        <Routes>
          <Route path="/wallet" element={<WalletPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

it('shows the balance, the totals and each transaction with its resulting balance', async () => {
  getMyWallet.mockResolvedValue({
    balance: 800,
    transactions: [
      transaction(1, {
        type: 'debit',
        amount: 2400,
        balanceAfter: 800,
        description: 'Extra hours payment, Winter 2026/2027',
        related: { kind: 'FinancialRecord', id: 'rec1' },
      }),
      transaction(2, {
        amount: 3200,
        balanceAfter: 3200,
        description: 'Refund of extra hours payment',
        related: { kind: 'ExtraHoursRequest', id: 'req1' },
      }),
    ],
  });
  renderPage();

  expect(await screen.findByRole('heading', { name: 'My wallet' })).toBeTruthy();
  expect(screen.getByText('Current balance')).toBeTruthy();
  expect(screen.getAllByText('EGP 800.00').length).toBeGreaterThan(0);
  // only the balance is a tile: the lifetime totals are not shown (the table has every amount)
  expect(screen.queryByText('Refunded to you')).toBeNull();
  expect(screen.queryByText('Paid from wallet')).toBeNull();
  expect(screen.getAllByText('EGP 3,200.00').length).toBeGreaterThan(0);

  const rows = screen.getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(within(rows[1]).getByText('Payment (debit)')).toBeTruthy();
  expect(within(rows[1]).getByText('-EGP 2,400.00')).toBeTruthy();
  expect(within(rows[2]).getByText('Refund (credit)')).toBeTruthy();
  expect(within(rows[2]).getByText('+EGP 3,200.00')).toBeTruthy();
});

it('opens the related payment or request', async () => {
  getMyWallet.mockResolvedValue({
    balance: 0,
    transactions: [
      transaction(1, { type: 'debit', related: { kind: 'FinancialRecord', id: 'rec1' } }),
    ],
  });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'View payment' }));
  expect(await screen.findByText('at /extra-hours-payments/rec1')).toBeTruthy();
});

it('says when there are no transactions yet', async () => {
  getMyWallet.mockResolvedValue({ balance: 0, transactions: [] });
  renderPage();
  expect(await screen.findByText('No wallet transactions yet')).toBeTruthy();
  expect(screen.getAllByText('EGP 0.00').length).toBeGreaterThan(0);
});

it('pages a long history ten at a time', async () => {
  getMyWallet.mockResolvedValue({
    balance: 1200,
    transactions: Array.from({ length: 12 }, (_, i) => transaction(i + 1)),
  });
  renderPage();
  expect(await screen.findByText('Refund 1')).toBeTruthy();
  expect(screen.queryByText('Refund 11')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
  expect(await screen.findByText('Refund 11')).toBeTruthy();
  expect(screen.queryByText('Refund 1')).toBeNull();
});

it('shows the error with a retry', async () => {
  getMyWallet.mockRejectedValueOnce({
    response: { data: { message: 'Student profile not found' } },
  });
  getMyWallet.mockResolvedValueOnce({ balance: 0, transactions: [] });
  renderPage();
  expect(await screen.findByText('Student profile not found')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No wallet transactions yet')).toBeTruthy();
});
