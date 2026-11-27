import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { listMyPaymentHistory } from '../../api/myExtraHours';
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  methodLabel,
  optionLabel,
  termLabel,
} from './format';
import { CoursesCell } from './CourseCells';

// REQ-097 (recipe 4.1, list page): the advising student's extra-hours payments and deferred charges, newest first,
// each with its settlement option and status, and the term and courses of the request it settles. REQ-094: a paid row
// opens its payment receipt and a deferred row its deferred-payment confirmation.
// REQ-094: only a payment has a receipt and only a deferral a confirmation; failed and cancelled card attempts have
// no document. REQ-102: a refunded payment keeps its receipt and a cancelled deferred charge its confirmation.
const documentLabel = (row) => {
  if (row.status === 'paid' || row.status === 'refunded') return 'View receipt';
  if (row.status === 'deferred') return 'View confirmation';
  if (row.status === 'cancelled' && row.deferredChargeRef) return 'View confirmation';
  return null;
};

export default function PaymentHistoryPage() {
  const navigate = useNavigate();
  const { page, setPage } = useUrlListState({});
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    listMyPaymentHistory({ page })
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) =>
        setState({ items: [], meta: null, loading: false, error: getErrorMessage(err) }),
      );
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const columns = [
    { key: 'createdAt', header: 'Date', render: (row) => formatDateTime(row.createdAt) },
    { key: 'term', header: 'Term', render: (row) => termLabel(row.request?.term) },
    {
      key: 'courses',
      header: 'Courses',
      // each course with its name; a reply without `courses` still shows the codes
      render: (row) => (
        <CoursesCell
          courses={
            row.request?.courses ?? row.request?.courseCodes?.map((courseCode) => ({ courseCode }))
          }
        />
      ),
    },
    { key: 'option', header: 'Settlement option', render: (row) => optionLabel(row.option) },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'method', header: 'Method', render: (row) => methodLabel(row.method) },
    { key: 'amount', header: 'Amount', align: 'right', render: (row) => formatMoney(row.amount) },
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => row.transactionRef ?? row.deferredChargeRef ?? '-',
    },
    {
      key: 'details',
      header: 'Details',
      render: (row) => {
        if (row.reversal) {
          const what = row.status === 'refunded' ? 'Refunded to your wallet' : 'Charge cancelled';
          return `${what} on ${formatDate(row.reversal.at)}${row.reversal.reason ? `: ${row.reversal.reason}` : ''}`;
        }
        if (row.failureReason) return row.failureReason;
        if (row.installment)
          return `${row.installment.label}, due ${formatDate(row.installment.dueDate)}`;
        return '-';
      },
    },
    {
      key: 'document',
      header: 'Document',
      render: (row) => {
        const label = documentLabel(row);
        if (!label) return '-';
        return (
          <Button size="small" onClick={() => navigate(`/extra-hours-payments/${row._id}`)}>
            {label}
          </Button>
        );
      },
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Payment history"
        description="Every payment and deferred charge for your extra hours, newest first."
      />
      <SectionCard flush>
        <DataTable
          columns={columns}
          rows={state.items}
          loading={state.loading}
          error={state.error}
          onRetry={load}
          meta={state.meta}
          onPageChange={setPage}
          emptyTitle="No payments yet"
          emptyDescription="When you pay for approved extra hours or add them to your next installment, the record appears here."
        />
      </SectionCard>
    </PageContainer>
  );
}
