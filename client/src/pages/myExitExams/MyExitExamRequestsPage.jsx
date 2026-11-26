import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { Stack } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import { listMyExitExamRequests } from '../../api/myExitExam';
import { EXIT_EXAM_STATUS_OPTIONS } from '../../utils/constants';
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

const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY') : '—');

// REQ-115: an advising student sees the status and the Coordinator's response of their exit-exam requests.
export default function MyExitExamRequestsPage() {
  const navigate = useNavigate();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({ status: '' });
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    listMyExitExamRequests({ status: values.status, page })
      .then(({ items, meta }) => setState({ items, meta, loading: false, error: '' }))
      .catch((err) =>
        setState({ items: [], meta: null, loading: false, error: getErrorMessage(err) }),
      );
  }, [values.status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const columns = [
    { key: 'courseCode', header: 'Course' },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'requestedAt', header: 'Requested on', render: (row) => formatDate(row.requestedAt) },
    { key: 'advisor', header: 'Requested by', render: (row) => row.advisor ?? '—' },
    { key: 'decidedAt', header: 'Decided on', render: (row) => formatDate(row.decision?.at) },
    {
      key: 'response',
      header: 'Coordinator response',
      render: (row) =>
        row.decision
          ? row.decision.note || 'No comment was left.'
          : 'Waiting for the Coordinator’s decision.',
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        count={recordCount({
          loading: state.loading,
          meta: state.meta,
          rows: state.items,
          noun: 'request',
        })}
        title="My exit-exam requests"
        description="See whether your advisor's exit-exam request was approved or rejected, and what the Coordinator said."
      />
      <SectionCard>
        <Stack spacing={2}>
          <FilterBar
            filters={[
              {
                name: 'status',
                label: 'Status',
                value: values.status,
                onChange: (v) => setValue('status', v),
                options: EXIT_EXAM_STATUS_OPTIONS,
              },
            ]}
            showReset={hasFilters}
            onReset={reset}
          />
          <DataTable
            fill
            columns={columns}
            rows={state.items}
            loading={state.loading}
            error={state.error}
            onRetry={load}
            meta={state.meta}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/my-exit-exam-requests/${row.id}`)}
            emptyTitle="No exit-exam requests"
            emptyDescription="If your advisor requests an exit exam for you, it will appear here."
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
