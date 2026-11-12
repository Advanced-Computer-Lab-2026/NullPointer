import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { getGraduationReviews } from '../../api/graduationReviews';
import { DataTable, FilterBar, PageContainer, PageHeader, SectionCard, StatusChip, useUrlListState } from '../../ui';

const STATUSES = ['draft', 'submitted', 'accepted'];

export default function GraduationReviewsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({ status: '' });
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    
    const params = { page };
    if (values.status) params.status = values.status; // Prevent empty-string 400 errors

    getGraduationReviews(params)
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) => setState({ items: [], meta: null, loading: false, error: getErrorMessage(err) }));
  }, [values.status, page]);

  useEffect(() => { load(); }, [load]);

 const columns = [
    { key: 'student', header: 'Student', render: (row) => `${row.student?.user?.fullName || 'Unknown'} (${row.student?.studentId})` },
    { key: 'advisor', header: 'Advisor', render: (row) => row.advisor?.fullName || 'Unknown' },
    { key: 'updatedAt', header: 'Last Updated', render: (row) => new Date(row.updatedAt).toLocaleDateString() },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
  ];

  return (
    <PageContainer>
      <PageHeader title="Graduation Plan Reviews" description="View graduation plans and track their statuses." />
      <SectionCard>
        <Stack spacing={2}>
          <FilterBar
            filters={[{ name: 'status', label: 'Status', value: values.status, onChange: (v) => setValue('status', v), options: STATUSES }]}
            showReset={hasFilters}
            onReset={reset}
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
            emptyTitle="No plans found"
            emptyDescription="There are no graduation plans matching your criteria."
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}