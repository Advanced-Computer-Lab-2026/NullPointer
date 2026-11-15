import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import { listReversibleRequests } from '../../api/extraHoursReversals';
import {
  DataTable,
  FilterBar,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import { formatDate, formatMoney, optionLabel, termLabel } from '../myExtraHours/format';

const EMPTY_FILTERS = { q: '', status: '' };
// a student ID is digits and a dash (64-12345); part of one is allowed while searching
const STUDENT_ID_SEARCH = /^[\d-]{1,10}$/;

const STATUS_OPTIONS = [
  { value: 'paid', label: 'Paid' },
  { value: 'deferred_to_next_installment', label: 'Deferred to next installment' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'cancelled', label: 'Cancelled' },
];

// What the Coordinator or Administrator can do with each row.
const ACTION_LABELS = {
  refund: 'Refund to wallet',
  cancel_charge: 'Cancel deferred charge',
};

// REQ-102 (recipe 4.1, list page): the Coordinator or Administrator finds a paid or deferred extra-hours request
// that was cancelled outside the app and opens it to refund the payment or cancel the deferred charge. Refunded and
// cancelled requests stay listed, so the reversal history can be checked.
export default function ReversalsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);

  const studentId = values.q.trim();
  const invalidStudentId = studentId !== '' && !STUDENT_ID_SEARCH.test(studentId);
  const params = { page, studentId: studentId || undefined, status: values.status || undefined };
  const { data, loading, error, reload } = useRemoteData(
    () => (invalidStudentId ? { items: [], meta: null } : listReversibleRequests(params)),
    JSON.stringify({ ...params, invalidStudentId }),
  );

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => `${r.student?.fullName ?? '-'} (${r.student?.studentId ?? '-'})`,
    },
    { key: 'term', header: 'Term', render: (r) => termLabel(r.term) },
    { key: 'courses', header: 'Courses', render: (r) => r.courseCodes?.join(', ') || '-' },
    { key: 'totalHours', header: 'Extra hours', align: 'right' },
    {
      key: 'totalCost',
      header: 'Amount',
      align: 'right',
      render: (r) => formatMoney(r.totalCost),
    },
    {
      key: 'option',
      header: 'Settlement option',
      render: (r) => optionLabel(r.settlement?.option),
    },
    {
      key: 'status',
      header: 'Settlement status',
      render: (r) => <StatusChip status={r.settlement?.status} />,
    },
    { key: 'decidedAt', header: 'Approved on', render: (r) => formatDate(r.decidedAt) },
    {
      key: 'action',
      header: 'Can be',
      render: (r) => ACTION_LABELS[r.action] ?? 'Already reversed',
    },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Extra-hours refunds"
        description="Refund a paid extra-hours charge to the student's wallet or cancel a deferred one when a request is cancelled."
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
                label: 'Settlement status',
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
            columns={columns}
            rows={loading ? [] : (data?.items ?? [])}
            loading={loading}
            error={error}
            onRetry={reload}
            meta={data?.meta ?? undefined}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/extra-hours-refunds/${row.id}`)}
            emptyTitle={
              hasFilters ? 'No requests match these filters' : 'No paid or deferred requests'
            }
            emptyDescription={
              hasFilters
                ? 'Change the search or filter, or clear them to see every request.'
                : 'Approved extra-hours requests appear here once the student pays them or adds them to an installment.'
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
