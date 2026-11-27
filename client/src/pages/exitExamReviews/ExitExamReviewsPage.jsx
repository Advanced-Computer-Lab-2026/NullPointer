import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Button, Stack } from '@mui/material';
import { listExitExamReviews } from '../../api/exitExamReviews';
import { NoWrap, TwoLines } from '../../components/StudentCells';
import useRemoteData from '../extraHours/useRemoteData';
import {
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
  recordCount,
} from '../../ui';
import ExitExamReviewDialog from './ExitExamReviewDialog';

const EMPTY_FILTERS = { status: '' };
const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY') : '-');

// A decided request shows who decided and when, with the note under it (the helper wraps the second line).
const decisionCell = (row) =>
  row.status === 'pending' ? (
    '-'
  ) : (
    <TwoLines
      main={`${row.decidedBy?.fullName ?? '-'} · ${formatDate(row.decidedAt)}`}
      sub={row.responseNote || 'No note'}
      wrapSub
    />
  );

// REQ-109: the Coordinator reads the exit exam requests the advisors sent (REQ-108), pending first, and approves or
// rejects each pending one with a response note. A decided request shows its decision in the table. The status filter
// and the page live in the URL.
export default function ExitExamReviewsPage() {
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  // The request and the decision being confirmed: { request, decision: 'approved' | 'rejected' }, or null.
  const [deciding, setDeciding] = useState(null);
  const { status } = values;
  const params = useMemo(() => ({ page, status: status || undefined }), [page, status]);
  const list = useRemoteData(() => listExitExamReviews(params), JSON.stringify(params));

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (row) => (
        <TwoLines main={row.student?.fullName ?? '—'} sub={row.student?.studentId ?? '—'} />
      ),
    },
    {
      key: 'advisor',
      header: 'Advisor',
      render: (row) => <NoWrap>{row.advisor?.fullName ?? '-'}</NoWrap>,
    },
    { key: 'courseCode', header: 'Course', render: (row) => <NoWrap>{row.courseCode}</NoWrap> },
    { key: 'reason', header: 'Reason', width: 280 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    {
      key: 'createdAt',
      header: 'Requested',
      render: (row) => <NoWrap>{formatDate(row.createdAt)}</NoWrap>,
    },
    { key: 'decision', header: 'Decision', width: 260, render: decisionCell },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) =>
        row.status === 'pending' ? (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button
              size="small"
              variant="outlined"
              color="error"
              onClick={() => setDeciding({ request: row, decision: 'rejected' })}
            >
              Reject
            </Button>
            <Button
              size="small"
              variant="contained"
              onClick={() => setDeciding({ request: row, decision: 'approved' })}
            >
              Approve
            </Button>
          </Stack>
        ) : null,
    },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        count={recordCount({
          loading: list.loading,
          meta: list.data?.meta,
          rows: list.data?.items,
          noun: 'request',
        })}
        title="Exit exam requests"
        description="Requests from advisors to cover a failed course with an exit exam. Approve or reject each one with a note."
      />
      <SectionCard>
        <FilterBar
          filters={[
            {
              name: 'status',
              label: 'Status',
              value: status,
              onChange: (value) => setValue('status', value),
              options: STATUS_OPTIONS,
            },
          ]}
          showReset={hasFilters}
          onReset={reset}
        />
        <DataTable
          fill
          dense
          columns={columns}
          rows={list.loading ? [] : (list.data?.items ?? [])}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          meta={list.data?.meta}
          onPageChange={setPage}
          emptyTitle={hasFilters ? 'No requests match this filter' : 'No exit exam requests'}
          emptyDescription={
            hasFilters
              ? 'Change the status, or clear the filter to see every request.'
              : 'Requests from advisors appear here after they ask for an exit exam.'
          }
        />
      </SectionCard>

      <ExitExamReviewDialog
        key={deciding ? `${deciding.request.id}-${deciding.decision}` : 'closed'}
        request={deciding?.request ?? null}
        decision={deciding?.decision ?? null}
        onClose={() => setDeciding(null)}
        onDecided={() => {
          setDeciding(null);
          list.reload();
        }}
      />
    </PageContainer>
  );
}