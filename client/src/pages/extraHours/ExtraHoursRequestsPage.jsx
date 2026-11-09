import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../api/http';
import { listExtraCreditRequests } from '../../api/advisingSchedules';
import {
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import { formatEgp } from './formatEgp';

const DECISIONS = ['pending', 'approved', 'rejected'];

// REQ-084: the Coordinator sees every extra-hours request and opens one for its details.
export default function ExtraHoursRequestsPage() {
  const navigate = useNavigate();
  const { values, setValue, reset, hasFilters } = useUrlListState({ q: '', decision: '' });
  const [state, setState] = useState({ items: [], loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    listExtraCreditRequests({ decision: values.decision || undefined })
      .then((items) => setState({ items, loading: false, error: '' }))
      .catch((err) => setState({ items: [], loading: false, error: getErrorMessage(err) }));
  }, [values.decision]);

  useEffect(() => {
    load();
  }, [load]);

  // search by student ID, name or advisor, in the page (the list is already loaded)
  const rows = useMemo(() => {
    const q = values.q.trim().toLowerCase();
    if (!q) return state.items;
    return state.items.filter((r) =>
      [r.student?.studentId, r.student?.fullName, r.advisor?.fullName]
        .filter(Boolean)
        .some((text) => text.toLowerCase().includes(q)),
    );
  }, [state.items, values.q]);

  const columns = [
    { key: 'student', header: 'Student', render: (r) => `${r.student?.fullName} (${r.student?.studentId})` },
    { key: 'advisor', header: 'Requesting advisor', render: (r) => r.advisor?.fullName ?? '—' },
    { key: 'requestedHours', header: 'Extra hours' },
    { key: 'totalCost', header: 'Total cost', render: (r) => formatEgp(r.totalCost) },
    { key: 'decision', header: 'Decision', render: (r) => <StatusChip status={r.decision?.status} /> },
    { key: 'settlement', header: 'Settlement', render: (r) => <StatusChip status={r.settlementStatus} /> },
    { key: 'requestedAt', header: 'Submitted', render: (r) => dayjs(r.requestedAt).format('D MMM YYYY') },
  ];

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Extra-hours requests"
        description="All extra credit hour requests made by advisors, with their decision and settlement status."
      />
      <SectionCard>
        <Stack spacing={2}>
          <FilterBar
            search={{
              value: values.q,
              onChange: (v) => setValue('q', v),
              placeholder: 'Search by student ID, student or advisor',
            }}
            filters={[
              {
                name: 'decision',
                label: 'Decision',
                value: values.decision,
                onChange: (v) => setValue('decision', v),
                options: DECISIONS,
              },
            ]}
            showReset={hasFilters}
            onReset={reset}
          />
          <DataTable
            columns={columns}
            rows={rows}
            loading={state.loading}
            error={state.error}
            onRetry={load}
            onRowClick={(row) => navigate(`/extra-hours-requests/${row.id}`)}
            emptyTitle="No extra-hours requests"
            emptyDescription="Requests made by advisors from a student's page appear here."
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}