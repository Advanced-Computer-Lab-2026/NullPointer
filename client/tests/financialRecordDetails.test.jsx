import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import dayjs from 'dayjs';
import FinancialRecordDetailsPage from '../src/pages/financialRecords/FinancialRecordDetailsPage';
import { getFinancialRecord } from '../src/api/financialRecords';

// REQ-101: a financial record selected from the list's search or filter results opens its details.
vi.mock('../src/api/financialRecords', () => ({ getFinancialRecord: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const base = (overrides = {}) => ({
  id: '665f00000000000000aa11bb',
  status: 'paid',
  amount: 2400,
  option: 'pay_now',
  method: 'gateway',
  reference: 'TXN-9001',
  referenceType: 'transaction',
  transactionRef: 'TXN-9001',
  deferredChargeRef: null,
  relevantDate: '2026-11-05T09:30:00',
  createdAt: '2026-11-04T08:15:00',
  updatedAt: '2026-11-05T09:30:00',
  paidAt: '2026-11-05T09:30:00',
  failureReason: null,
  installment: null,
  reversal: null,
  student: { id: 's1', studentId: '64-10001', fullName: 'Ahmed Hassan', email: 'ahmed.hassan@student.guc.edu.eg' },
  request: {
    id: 'q1',
    code: 'A1B2C3D4',
    totalHours: 4,
    totalCost: 2400,
    decision: 'approved',
    settlementStatus: 'paid',
    courses: [
      {
        courseCode: 'CSEN601',
        courseName: 'Computer Graphics',
        hours: 2,
        isRepeat: false,
        subtotal: 1000,
      },
      { courseCode: 'MATH301', hours: 2, isRepeat: true, subtotal: 1400 },
    ],
    term: { id: 't1', label: '2026/2027 Winter' },
  },
  otherAttempts: [],
  ...overrides,
});

const renderAt = (id = 'r1') =>
  render(
    <MemoryRouter initialEntries={[`/financial-records/${id}`]}>
      <Routes>
        <Route path="/financial-records/:id" element={<FinancialRecordDetailsPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('FinancialRecordDetailsPage', () => {
  beforeEach(() => {
    getFinancialRecord.mockReset();
  });

  it('shows the loading state first', async () => {
    getFinancialRecord.mockReturnValue(new Promise(() => {}));
    renderAt();
    await waitFor(() => expect(getFinancialRecord).toHaveBeenCalledWith('r1'));
    expect(screen.queryByRole('heading', { name: /Financial record/ })).toBeNull();
    expect(screen.queryByText('Record')).toBeNull();
  });

  it('renders the record, student and request with formatted values', async () => {
    getFinancialRecord.mockResolvedValue(base());
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Financial record TXN-9001' })).toBeTruthy();
    expect(screen.getByText('A payment, deferred charge or reversal of an approved extra-hours request.')).toBeTruthy();
    expect(screen.getAllByText('EGP 2,400.00').length).toBe(2);
    expect(screen.getByText('Pay now')).toBeTruthy();
    expect(screen.getByText('Card (online)')).toBeTruthy();
    expect(screen.getByText('TXN-9001')).toBeTruthy();
    // each course named under its code; MATH301 has no name, so only its code shows
    expect(screen.getByText('Computer Graphics')).toBeTruthy();
    expect(screen.getByText('MATH301')).toBeTruthy();
    expect(screen.getByText(/\(Transaction\)/)).toBeTruthy();
    expect(screen.getByText('5 Nov 2026')).toBeTruthy();
    expect(screen.getByText(dayjs('2026-11-04T08:15:00').format('D MMM YYYY, HH:mm'))).toBeTruthy();
    expect(screen.getByText('Paid on')).toBeTruthy();
    expect(screen.queryByText('Failure reason')).toBeNull();
    expect(screen.queryByText('Installment')).toBeNull();
    // student
    expect(screen.getByText('Ahmed Hassan')).toBeTruthy();
    expect(screen.getByText('64-10001')).toBeTruthy();
    expect(screen.getByText('ahmed.hassan@student.guc.edu.eg')).toBeTruthy();
    // request
    expect(screen.getByText('A1B2C3D4')).toBeTruthy();
    expect(screen.getByText('2026/2027 Winter')).toBeTruthy();
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(screen.getByText('CSEN601')).toBeTruthy();
    expect(screen.getByText('MATH301')).toBeTruthy();
    expect(screen.getByText('Yes')).toBeTruthy();
    expect(screen.getByText('No')).toBeTruthy();
    expect(screen.getByText('EGP 1,400.00')).toBeTruthy();
    // no reversal, no other attempts
    expect(screen.queryByText('Reversal')).toBeNull();
    expect(screen.queryByText('Other attempts for this request')).toBeNull();
  });

  it('uses the short id in the title without a reference and shows failure reason and installment', async () => {
    getFinancialRecord.mockResolvedValue(
      base({
        status: 'failed',
        reference: null,
        referenceType: null,
        paidAt: null,
        failureReason: 'Card declined',
        installment: { label: 'Spring installment', dueDate: '2027-02-01T00:00:00' },
      }),
    );
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Financial record 00AA11BB' })).toBeTruthy();
    expect(screen.getByText('Card declined')).toBeTruthy();
    expect(screen.getByText('Spring installment, due 1 Feb 2027')).toBeTruthy();
    expect(screen.queryByText('Paid on')).toBeNull();
  });

  it('shows the reversal and the other attempts, and an attempt opens its own details', async () => {
    getFinancialRecord.mockResolvedValueOnce(
      base({
        status: 'refunded',
        reversal: {
          at: '2026-11-10T12:00:00',
          reason: 'Course cancelled',
          by: { id: 'u1', fullName: 'Sara Coordinator', email: 'sara@guc.edu.eg', role: 'coordinator' },
          walletTransactionId: 'WTX-55',
        },
        otherAttempts: [
          { id: 'r2', status: 'failed', amount: 2400, method: 'wallet', reference: 'TXN-8000', relevantDate: '2026-11-03T10:00:00' },
        ],
      }),
    );
    getFinancialRecord.mockResolvedValueOnce(base({ id: 'r2', reference: 'TXN-8000', status: 'failed' }));
    renderAt();
    expect(await screen.findByText('Reversal')).toBeTruthy();
    expect(screen.getByText('Course cancelled')).toBeTruthy();
    expect(screen.getByText(/Sara Coordinator, sara@guc.edu.eg, Coordinator/)).toBeTruthy();
    expect(screen.getByText('WTX-55')).toBeTruthy();
    expect(screen.getByText('Other attempts for this request')).toBeTruthy();
    const row = screen.getByText('TXN-8000').closest('tr');
    expect(within(row).getByText('Failed')).toBeTruthy();
    expect(within(row).getByText('Wallet')).toBeTruthy();
    expect(within(row).getByText('3 Nov 2026')).toBeTruthy();
    fireEvent.click(row);
    expect(await screen.findByRole('heading', { name: 'Financial record TXN-8000' })).toBeTruthy();
    expect(getFinancialRecord).toHaveBeenLastCalledWith('r2');
  });

  it('explains a missing student or request', async () => {
    getFinancialRecord.mockResolvedValue(base({ student: null, request: null }));
    renderAt();
    expect(await screen.findByText('The student linked to this record no longer exists.')).toBeTruthy();
    expect(screen.getByText('The extra-hours request linked to this record no longer exists.')).toBeTruthy();
  });

  it('keeps the request code and explains a request whose document was deleted', async () => {
    getFinancialRecord.mockResolvedValue(
      base({
        request: {
          id: '665f000000000000c8d9e0f1',
          code: 'C8D9E0F1',
          totalHours: null,
          totalCost: null,
          decision: null,
          settlementStatus: null,
          courses: [],
          term: null,
        },
      }),
    );
    renderAt();
    expect(await screen.findByText('The extra-hours request linked to this record no longer exists.')).toBeTruthy();
    expect(screen.getByText('C8D9E0F1')).toBeTruthy();
    expect(screen.queryByText('Total cost')).toBeNull();
  });

  it('shows "Record not found" without a retry for an unknown record', async () => {
    getFinancialRecord.mockRejectedValueOnce({ response: { status: 404, data: { message: 'Financial record not found' } } });
    renderAt('missing');
    expect(await screen.findByText('Record not found')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /try again|retry/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to financial records' })).toBeTruthy();
  });

  it('shows the server message for any other failure and retries', async () => {
    getFinancialRecord.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Could not load the record' } } });
    getFinancialRecord.mockResolvedValueOnce(base());
    renderAt('missing');
    expect(await screen.findByText('Could not load the record')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByRole('heading', { name: 'Financial record TXN-9001' })).toBeTruthy();
    expect(getFinancialRecord).toHaveBeenCalledTimes(2);
  });
});
