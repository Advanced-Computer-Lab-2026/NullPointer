import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import { listCancellationRequests } from '../../api/extraHoursReversals';
import {
  DataTable,
  FilterBar,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
  recordCount,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import { formatDateTime, formatMoney, termLabel } from '../myExtraHours/format';

const EMPTY_FILTERS = { q: '', status: '' };
// a student ID is digits and a dash (64-12345); part of one is allowed while searching
const STUDENT_ID_SEARCH = /^[\d-]{1,10}$/;

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

// What approving a request does.
const ACTION_LABELS = {
  refund: 'Refund to wallet',
  cancel_charge: 'Remove deferred charge',
};

// REQ-102 (option two, recipe 4.1 list page): the advising students' requests to cancel paid or deferred extra hours,
// newest first. The Coordinator or Administrator opens one to approve (refund or remove the charge) or reject it.
export default function ReversalsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);

  const studentId = values.q.trim();
  const invalidStudentId = studentId !== '' && !STUDENT_ID_SEARCH.test(studentId);
  const params = { page, studentId: studentId || undefined, status: values.status || undefined };
  const { data, loading, error, reload } = useRemoteData(
    () => (invalidStudentId ? { items: [], meta: null } : listCancellationRequests(params)),
    JSON.stringify({ ...params, invalidStudentId }),
  );

  const columns = [
    { key: 'createdAt', header: 'Asked on', render: (r) => formatDateTime(r.createdAt) },
    {
      key: 'student',
      header: 'Student',
      render: (r) => `${r.student?.fullName ?? '-'} (${r.student?.studentId ?? '-'})`,
    },
    { key: 'term', header: 'Term', render: (r) => termLabel(r.term) },
    { key: 'courses', header: 'Courses', render: (r) => r.courseCodes?.join(', ') || '-' },
    {
      key: 'totalCost',
      header: 'Amount',
      align: 'right',
      render: (r) => formatMoney(r.totalCost),
    },
    {
      key: 'settlement',
      header: 'Settlement',
      render: (r) => <StatusChip status={r.settlement?.status} />,
    },
    {
      key: 'action',
      header: 'If approved',
      render: (r) => (r.status === 'pending' ? (ACTION_LABELS[r.action] ?? '-') : '-'),
    },
    { key: 'status', header: 'Request', render: (r) => <StatusChip status={r.status} /> },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        count={recordCount({
          loading,
          meta: data?.meta,
          rows: data?.items,
          noun: 'request',
        })}
        title="Extra-hours cancellations"
        description="Students' requests to cancel paid or deferred extra hours. Open one to approve or reject it."
      />
      <SectionCard>
        <Stack spacing={2}>
          <FilterBar
            search={{
              value: values.q,
              onChange: (v) => setValue('q', v),
              placeholder: 'Search by student ID, like 64-12345',
            }}
            filters={[
              {
                name: 'status',
                label: 'Request status',
                value: values.status,
                onChange: (v) => setValue('status', v),
                options: STATUS_OPTIONS,
              },
            ]}
            showReset={hasFilters}
            onReset={reset}
          />
          {invalidStudentId && (
            <InlineAlert severity="warning">
              A student ID has only digits and a dash, like 64-12345. Check the search and try
              again.
            </InlineAlert>
          )}
          <DataTable
            fill
            columns={columns}
            rows={loading ? [] : (data?.items ?? [])}
            loading={loading}
            error={error}
            onRetry={reload}
            meta={data?.meta ?? undefined}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/extra-hours-refunds/${row.id}`)}
            emptyTitle={hasFilters ? 'No requests match these filters' : 'No cancellation requests'}
            emptyDescription={
              hasFilters
                ? 'Change the search or filter, or clear them to see every request.'
                : 'When an advising student asks to cancel paid or deferred extra hours, the request appears here.'
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
