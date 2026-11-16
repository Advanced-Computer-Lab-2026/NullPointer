import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';
import FinancialRecordsPage from '../src/pages/financialRecords/FinancialRecordsPage';
import { exportFinancialRecords, listFinancialRecords } from '../src/api/financialRecords';
import { NotifyProvider } from '../src/ui';
import { navItems, routes } from '../src/areas/financialRecords';
import { ROLES } from '../src/utils/constants';

// REQ-098 list of extra-hours financial records, REQ-099 search, REQ-100 filters by date, option and status,
// REQ-101 a row opens its details, REQ-127 CSV export.
vi.mock('../src/api/financialRecords', () => ({ listFinancialRecords: vi.fn(), exportFinancialRecords: vi.fn() }));
vi.mock('../src/api/http', () => ({
  default: {},
  getErrorMessage: (error) => error.response?.data?.message || 'Network error',
}));

const record = (overrides = {}) => ({
  id: 'r1',
  student: { id: 's1', studentId: '64-10001', fullName: 'Ahmed Hassan' },
  request: { id: 'q1', code: 'A1B2C3D4', totalHours: 3 },
  amount: 1250,
  option: 'pay_now',
  method: 'wallet',
  status: 'paid',
  reference: 'TXN-12345',
  referenceType: 'transaction',
  transactionRef: 'TXN-12345',
  deferredChargeRef: null,
  relevantDate: '2026-11-05T09:30:00',
  createdAt: '2026-11-05T09:30:00',
  ...overrides,
});
const deferred = record({
  id: 'r2',
  student: { id: 's2', studentId: '64-10002', fullName: 'Mona Adel' },
  request: { id: 'q2', code: 'FFEE0011', totalHours: 2 },
  amount: 2800,
  option: 'next_installment',
  method: null,
  status: 'deferred',
  reference: 'DEF-777',
  referenceType: 'deferred_charge',
  transactionRef: null,
  deferredChargeRef: 'DEF-777',
});
const page = (items) => ({ items, meta: { page: 1, limit: 20, total: items.length, pages: 1 } });

function Probe() {
  const location = useLocation();
  return <div data-testid="search">{location.search}</div>;
}
function DetailsProbe() {
  const location = useLocation();
  return <div data-testid="details">{location.pathname}</div>;
}
const renderAt = (url = '/financial-records') =>
  render(
    <NotifyProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/financial-records" element={<><FinancialRecordsPage /><Probe /></>} />
          <Route path="/financial-records/:id" element={<DetailsProbe />} />
        </Routes>
      </MemoryRouter>
    </NotifyProvider>,
  );
const exportButton = () => screen.getByRole('button', { name: 'Export CSV' });
const lastParams = () => listFinancialRecords.mock.calls.at(-1)[0];

async function pick(name, label) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }));
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: label }));
}

describe('FinancialRecordsPage', () => {
  beforeEach(() => {
    listFinancialRecords.mockReset();
    exportFinancialRecords.mockReset();
    listFinancialRecords.mockResolvedValue(page([record(), deferred]));
  });

  it('renders the record rows', async () => {
    renderAt();
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Financial records' })).toBeTruthy();
    expect(screen.getByText('64-10001')).toBeTruthy();
    expect(screen.getByText('A1B2C3D4')).toBeTruthy();
    expect(screen.getByText('3 h')).toBeTruthy();
    expect(screen.getByText('EGP 1,250.00')).toBeTruthy();
    expect(screen.getByText('EGP 2,800.00')).toBeTruthy();
    expect(screen.getAllByText('5 Nov 2026')).toHaveLength(2);
    expect(screen.getByText('Pay now')).toBeTruthy();
    expect(screen.getByText('Wallet')).toBeTruthy();
    expect(screen.getByText('Next installment')).toBeTruthy();
    expect(screen.getByText('TXN-12345')).toBeTruthy();
    expect(screen.getByText('Transaction')).toBeTruthy();
    expect(screen.getByText('DEF-777')).toBeTruthy();
    expect(screen.getByText('Deferred charge')).toBeTruthy();
    expect(screen.getByText('Paid')).toBeTruthy();
    expect(screen.getByText('Deferred')).toBeTruthy();
    expect(lastParams()).toEqual(
      expect.objectContaining({ page: 1, q: undefined, option: undefined, status: undefined, from: undefined, to: undefined }),
    );
  });

  it('shows "-" when a record has no reference', async () => {
    listFinancialRecords.mockResolvedValue(page([record({ reference: null, referenceType: null, method: 'gateway' })]));
    renderAt();
    expect(await screen.findByText('Card (online)')).toBeTruthy();
    expect(screen.queryByText('Transaction')).toBeNull();
    expect(screen.getAllByText('-').length).toBeGreaterThan(0);
  });

  it('shows "-" for a deleted student and no hours when totalHours is missing', async () => {
    listFinancialRecords.mockResolvedValue(
      page([
        record({
          student: { id: 's9', studentId: null, fullName: null },
          request: { id: 'q9', code: '0000ABCD', totalHours: null },
        }),
      ]),
    );
    renderAt();
    expect(await screen.findByText('0000ABCD')).toBeTruthy();
    expect(screen.getAllByText('-').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/ h$/)).toBeNull();
    expect(screen.getByText('EGP 1,250.00')).toBeTruthy();
  });

  it('writes the trimmed search to the URL and sends it to the API', async () => {
    renderAt();
    await screen.findByText('Ahmed Hassan');
    fireEvent.change(screen.getByLabelText('Search by student ID, request ID or reference'), {
      target: { value: '  TXN-12345  ' },
    });
    await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ q: 'TXN-12345' })));
    expect(screen.getByTestId('search').textContent).toContain('q=');
  });

  it('cuts a long search to 100 characters', async () => {
    renderAt(`/financial-records?q=${'a'.repeat(150)}`);
    await screen.findByText('Ahmed Hassan');
    expect(lastParams().q).toBe('a'.repeat(100));
  });

  it('ignores a hand-edited option or status the server does not accept', async () => {
    renderAt('/financial-records?option=free&status=lost&q=TXN');
    await waitFor(() => expect(listFinancialRecords).toHaveBeenCalled());
    expect(lastParams().option).toBeUndefined();
    expect(lastParams().status).toBeUndefined();
    expect(lastParams().q).toBe('TXN');
  });

  it('calls the API with the settlement option and status filters', async () => {
    renderAt();
    await screen.findByText('Ahmed Hassan');
    await pick('Settlement option', 'Next installment');
    await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ option: 'next_installment' })));
    await pick('Status', 'Refunded');
    await waitFor(() =>
      expect(lastParams()).toEqual(expect.objectContaining({ option: 'next_installment', status: 'refunded' })),
    );
    expect(screen.getByTestId('search').textContent).toContain('option=next_installment');
    expect(screen.getByTestId('search').textContent).toContain('status=refunded');
  });

  it('sends the date range as the start and end of the local days', async () => {
    renderAt('/financial-records?from=2026-11-01&to=2026-11-03');
    await screen.findByText('Ahmed Hassan');
    expect(lastParams()).toEqual(
      expect.objectContaining({
        from: dayjs('2026-11-01').startOf('day').toISOString(),
        to: dayjs('2026-11-03').endOf('day').toISOString(),
      }),
    );
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-04' } });
    await waitFor(() => expect(lastParams().to).toBe(dayjs('2026-11-04').endOf('day').toISOString()));
  });

  it('does not call the API when To is before From', async () => {
    renderAt('/financial-records?from=2026-11-05');
    await screen.findByText('Ahmed Hassan');
    const calls = listFinancialRecords.mock.calls.length;
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-01' } });
    expect(await screen.findByText('Pick a date on or after the From date.')).toBeTruthy();
    expect(listFinancialRecords.mock.calls.length).toBe(calls);
  });

  it('clears every filter with reset', async () => {
    renderAt('/financial-records?q=64-10001&option=pay_now&status=paid&from=2026-11-01&to=2026-11-03');
    await screen.findByText('Ahmed Hassan');
    expect(lastParams()).toEqual(expect.objectContaining({ q: '64-10001', option: 'pay_now', status: 'paid' }));
    fireEvent.click(screen.getAllByRole('button', { name: /clear filters|reset/i })[0]);
    await waitFor(() =>
      expect(lastParams()).toEqual(
        expect.objectContaining({ q: undefined, option: undefined, status: undefined, from: undefined, to: undefined }),
      ),
    );
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('shows the empty states, with and without filters', async () => {
    listFinancialRecords.mockResolvedValue(page([]));
    renderAt();
    expect(await screen.findByText('No financial records yet')).toBeTruthy();
    expect(
      screen.getByText('Records appear when an advising student pays or defers an approved extra-hours request.'),
    ).toBeTruthy();
    await pick('Status', 'Failed');
    expect(await screen.findByText('No records match these filters')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' }).at(-1));
    expect(await screen.findByText('No financial records yet')).toBeTruthy();
  });

  it('shows the error and retries', async () => {
    listFinancialRecords.mockRejectedValueOnce({ response: { data: { message: 'Could not load the records' } } });
    renderAt();
    expect(await screen.findByText('Could not load the records')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByText('Ahmed Hassan')).toBeTruthy();
  });

  it('opens the details of a clicked row (REQ-101)', async () => {
    renderAt('/financial-records?status=paid');
    fireEvent.click(await screen.findByText('Ahmed Hassan'));
    expect((await screen.findByTestId('details')).textContent).toBe('/financial-records/r1');
  });

  describe('export (REQ-127)', () => {
    let click;
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:csv');
      URL.revokeObjectURL = vi.fn();
      click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    });

    it('exports the current filters and search, without the page, and downloads the file', async () => {
      const blob = new Blob(['a,b']);
      exportFinancialRecords.mockResolvedValue({ blob, fileName: 'financial-records-2026-11-15.csv' });
      renderAt('/financial-records?q=TXN&status=paid&option=pay_now&from=2026-11-01&to=2026-11-03&page=2');
      await screen.findByText('Ahmed Hassan');
      fireEvent.click(exportButton());
      expect(await screen.findByText('Financial records exported')).toBeTruthy();
      expect(exportFinancialRecords).toHaveBeenCalledWith({
        q: 'TXN',
        option: 'pay_now',
        status: 'paid',
        from: dayjs('2026-11-01').startOf('day').toISOString(),
        to: dayjs('2026-11-03').endOf('day').toISOString(),
      });
      const { page: _page, ...listFilters } = lastParams();
      expect(exportFinancialRecords.mock.calls[0][0]).toEqual(listFilters);
      expect(exportFinancialRecords.mock.calls[0][0]).not.toHaveProperty('page');
      expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
      expect(click).toHaveBeenCalled();
    });

    it('warns when more records match than the export holds (newest 5,000 only)', async () => {
      listFinancialRecords.mockResolvedValue({ items: [record()], meta: { page: 1, limit: 20, total: 6200, pages: 310 } });
      exportFinancialRecords.mockResolvedValue({ blob: new Blob(['x']), fileName: 'f.csv' });
      renderAt();
      await screen.findByText('Ahmed Hassan');
      fireEvent.click(exportButton());
      expect(
        await screen.findByText('Exported the newest 5,000 of 6,200 records. Narrow the filters to export the rest.'),
      ).toBeTruthy();
      expect(screen.queryByText('Financial records exported')).toBeNull();
    });

    it('shows the server message when the export fails', async () => {
      exportFinancialRecords.mockRejectedValue({ response: { data: { message: 'Invalid date range' } } });
      renderAt();
      await screen.findByText('Ahmed Hassan');
      fireEvent.click(exportButton());
      expect(await screen.findByText('Invalid date range')).toBeTruthy();
      await waitFor(() => expect(exportButton().disabled).toBe(false));
    });

    it('is disabled for an invalid range', async () => {
      renderAt('/financial-records?from=2026-11-05&to=2026-11-01');
      expect(await screen.findByText('Pick a date on or after the From date.')).toBeTruthy();
      expect(exportButton().disabled).toBe(true);
    });

    it('is disabled with a tooltip when there is nothing to export', async () => {
      listFinancialRecords.mockResolvedValue(page([]));
      renderAt();
      await screen.findByText('No financial records yet');
      expect(exportButton().disabled).toBe(true);
      expect(screen.getByLabelText('Nothing to export')).toBeTruthy();
    });

    it('runs one export at a time and ignores a second click', async () => {
      let finish;
      exportFinancialRecords.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      renderAt();
      await screen.findByText('Ahmed Hassan');
      fireEvent.click(exportButton());
      fireEvent.click(exportButton());
      expect(exportFinancialRecords).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(exportButton().disabled).toBe(true));
      finish({ blob: new Blob(['x']), fileName: 'f.csv' });
      expect(await screen.findByText('Financial records exported')).toBeTruthy();
      expect(exportFinancialRecords).toHaveBeenCalledTimes(1);
    });
  });
});

describe('financialRecords area', () => {
  it('registers the list, the details page and the nav item for coordinator and administrator only', () => {
    expect(routes.map((r) => [r.path, r.roles])).toEqual([
      ['/financial-records', [ROLES.COORDINATOR, ROLES.ADMINISTRATOR]],
      ['/financial-records/:id', [ROLES.COORDINATOR, ROLES.ADMINISTRATOR]],
    ]);
    expect(navItems.map((n) => [n.label, n.path, n.roles, n.group])).toEqual([
      ['Financial records', '/financial-records', [ROLES.COORDINATOR, ROLES.ADMINISTRATOR], 'Finance'],
    ]);
  });
});
