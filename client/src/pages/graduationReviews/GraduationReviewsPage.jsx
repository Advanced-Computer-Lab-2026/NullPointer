import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { Button } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { getGraduationReviewAdvisors, getGraduationReviews } from '../../api/graduationReviews';
import { DataTable, FilterBar, PageContainer, PageHeader, SectionCard, StatusChip, useUrlListState } from '../../ui';

const STATUS_OPTIONS = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'accepted', label: 'Accepted' },
];
// REQ-111: submission date presets. The server also accepts exact submittedFrom / submittedTo timestamps.
const SUBMITTED_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

export default function GraduationReviewsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdvisor = user?.role === ROLES.ADVISOR; // only advisors create plans (REQ-103)
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    q: '',
    status: '',
    advisor: '',
    submitted: '',
  });
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });
  const [advisors, setAdvisors] = useState([]);

  // Only the Coordinator filters by advisor (an advisor sees only their own plans).
  useEffect(() => {
    if (isAdvisor) return;
    getGraduationReviewAdvisors()
      .then(setAdvisors)
      .catch(() => setAdvisors([]));
  }, [isAdvisor]);

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    const params = { page, limit: 20 };
    if (values.q) params.q = values.q;
    if (values.status) params.status = values.status;
    if (values.advisor) params.advisor = values.advisor;
    if (values.submitted) {
      params.submittedFrom = dayjs().subtract(Number(values.submitted), 'day').startOf('day').toISOString();
    }
    getGraduationReviews(params)
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) => setState((s) => ({ ...s, loading: false, error: getErrorMessage(err) })));
  }, [page, values.q, values.status, values.advisor, values.submitted]);

  useEffect(() => {
    load();
  }, [load]);

  const filters = [
    { name: 'status', label: 'Status', value: values.status, onChange: (v) => setValue('status', v), options: STATUS_OPTIONS },
    ...(advisors.length
      ? [
        {
          name: 'advisor',
          label: 'Advisor',
          value: values.advisor,
          onChange: (v) => setValue('advisor', v),
          options: advisors.map((advisor) => ({ value: advisor._id, label: advisor.fullName })),
        },
      ]
      : []),
        // REQ-111: the date filter, like the advisor filter and the search (REQ-112), is for the Coordinator.
    ...(isAdvisor
      ? []
      : [{ name: 'submitted', label: 'Submitted', value: values.submitted, onChange: (v) => setValue('submitted', v), options: SUBMITTED_OPTIONS }]),
  ];

  const columns = [
    { key: 'student', header: 'Student', render: (row) => row.student?.user?.fullName ?? 'Unknown' },
    { key: 'studentId', header: 'Student ID', render: (row) => row.student?.studentId ?? '—' },
    { key: 'advisor', header: 'Advisor', render: (row) => row.advisor?.fullName ?? 'Unknown' },
    { key: 'terms', header: 'Terms planned', render: (row) => row.terms?.length ?? 0 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'submittedAt', header: 'Submitted', render: (row) => (row.submittedAt ? dayjs(row.submittedAt).format('D MMM YYYY') : '-') },
    { key: 'updatedAt', header: 'Last updated', render: (row) => dayjs(row.updatedAt).format('D MMM YYYY') },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Graduation plans"
        description="Submitted graduation plans and their statuses."
        actions={
          isAdvisor && (
            <Button
              variant="contained"
              onClick={() =>
                // The plan page asks for the Student ID; its breadcrumb and Back return to this list.
                navigate('/graduation-plans/new', {
                  state: { label: 'New graduation plan', trail: [{ label: 'Graduation plans', to: '/graduation-reviews' }] },
                })
              }
            >
              Create graduation plan
            </Button>
          )
        }
      />
      <SectionCard>
        <FilterBar
          search={
            isAdvisor
              ? undefined
              : { value: values.q, onChange: (v) => setValue('q', v), placeholder: 'Search by student ID, advisor name or email' }
          }
          filters={filters}
          onReset={reset}
          showReset={hasFilters}
        />
        <DataTable
          columns={columns}
          rows={state.items}
          loading={state.loading}
          error={state.error}
          onRetry={load}
          meta={state.meta}
          onPageChange={setPage}
          onRowClick={(row) => navigate(`/graduation-reviews/${row._id}`)}
          emptyTitle="No graduation plans"
          emptyDescription="No submitted plans match your search or filters."
        />
      </SectionCard>
    </PageContainer>
  );
}