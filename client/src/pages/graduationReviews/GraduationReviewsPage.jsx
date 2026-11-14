import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { getGraduationReviews } from '../../api/graduationReviews';
import { DataTable, FilterBar, PageContainer, PageHeader, SectionCard, StatusChip, useUrlListState } from '../../ui';

const STATUS_OPTIONS = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'accepted', label: 'Accepted' },
];

export default function GraduationReviewsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({ status: '' });
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    const params = { page, limit: 20 };
    if (values.status) params.status = values.status;
    getGraduationReviews(params)
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) => setState((s) => ({ ...s, loading: false, error: getErrorMessage(err) })));
  }, [page, values.status]);

  useEffect(() => {
    load();
  }, [load]);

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
      <PageHeader title="Graduation plan reviews" description="Submitted graduation plans and their statuses." />
      <SectionCard>
        <FilterBar
          filters={[{ name: 'status', label: 'Status', value: values.status, onChange: (v) => setValue('status', v), options: STATUS_OPTIONS }]}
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
          emptyDescription="No submitted plans match your filter."
        />
      </SectionCard>
    </PageContainer>
  );
}