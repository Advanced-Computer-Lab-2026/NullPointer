import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { Button, Stack, Typography } from '@mui/material';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { getGraduationReviewAdvisors, getGraduationReviews } from '../../api/graduationReviews';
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

const STATUS_OPTIONS = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'accepted', label: 'Accepted' },
];

export default function GraduationReviewsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdvisor = user?.role === ROLES.ADVISOR; // only advisors create plans (REQ-103)
  // REQ-111 filters and REQ-112 search live in the URL. submittedFrom / submittedTo are calendar days (YYYY-MM-DD).
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    q: '',
    status: '',
    advisor: '',
    submittedFrom: '',
    submittedTo: '',
  });
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: '' });
  const [advisors, setAdvisors] = useState([]);
  const latestRequest = useRef(0);
  const invalidRange = Boolean(
    values.submittedFrom && values.submittedTo && values.submittedTo < values.submittedFrom,
  );

  // Only the Coordinator filters by advisor (an advisor sees only their own plans).
  useEffect(() => {
    if (isAdvisor) return;
    getGraduationReviewAdvisors()
      .then(setAdvisors)
      .catch(() => setAdvisors([]));
  }, [isAdvisor]);

  const load = useCallback(() => {
    if (invalidRange) return;
    const request = ++latestRequest.current; // a slower, older answer never replaces the newer one
    setState((s) => ({ ...s, loading: true, error: '' }));
    const params = { page, limit: 20 };
    if (values.q) params.q = values.q;
    if (values.status) params.status = values.status;
    if (values.advisor) params.advisor = values.advisor;
    // The whole first and last day, in the user's time zone.
    if (values.submittedFrom)
      params.submittedFrom = dayjs(values.submittedFrom).startOf('day').toISOString();
    if (values.submittedTo)
      params.submittedTo = dayjs(values.submittedTo).endOf('day').toISOString();
    getGraduationReviews(params)
      .then(({ items, meta }) => {
        if (request === latestRequest.current) setState({ items, meta, loading: false, error: '' });
      })
      .catch((err) => {
        if (request === latestRequest.current)
          setState((s) => ({ ...s, loading: false, error: getErrorMessage(err) }));
      });
  }, [
    invalidRange,
    page,
    values.q,
    values.status,
    values.advisor,
    values.submittedFrom,
    values.submittedTo,
  ]);

  useEffect(() => {
    load();
  }, [load]);

  const filters = [
    {
      name: 'status',
      label: 'Status',
      value: values.status,
      onChange: (v) => setValue('status', v),
      options: STATUS_OPTIONS,
    },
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
  ];

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (row) => row.student?.user?.fullName ?? 'Unknown',
    },
    { key: 'studentId', header: 'Student ID', render: (row) => row.student?.studentId ?? '—' },
    {
      key: 'advisor',
      header: 'Advisor',
      // The email under the name, as on the other search pages: the search (REQ-112) matches either.
      render: (row) => (
        <Stack spacing={0.25}>
          <Typography variant="body2">{row.advisor?.fullName ?? 'Unknown'}</Typography>
          {row.advisor?.email && (
            <Typography variant="caption" color="text.secondary">
              {row.advisor.email}
            </Typography>
          )}
        </Stack>
      ),
    },
    { key: 'terms', header: 'Terms planned', render: (row) => row.terms?.length ?? 0 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    {
      key: 'submittedAt',
      header: 'Submitted',
      render: (row) => (row.submittedAt ? dayjs(row.submittedAt).format('D MMM YYYY') : '-'),
    },
    {
      key: 'updatedAt',
      header: 'Last updated',
      render: (row) => dayjs(row.updatedAt).format('D MMM YYYY'),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        count={recordCount({
          loading: state.loading,
          meta: state.meta,
          rows: state.items,
          noun: 'plan',
        })}
        title="Graduation plans"
        description="Submitted graduation plans and their statuses."
        actions={
          isAdvisor && (
            <Button
              variant="contained"
              onClick={() =>
                // The plan page asks for the Student ID; its breadcrumb and Back return to this list.
                navigate('/graduation-plans/new', {
                  state: {
                    label: 'New graduation plan',
                    trail: [{ label: 'Graduation plans', to: '/graduation-reviews' }],
                  },
                })
              }
            >
              Create graduation plan
            </Button>
          )
        }
      />
      <SectionCard>
        <Stack spacing={2}>
          {/* The search (REQ-112), the advisor filter and the submission dates (REQ-111) are for the Coordinator. */}
          <FilterBar
            search={
              isAdvisor
                ? undefined
                : {
                    value: values.q,
                    onChange: (v) => setValue('q', v),
                    placeholder: 'Search by student ID, advisor name or email',
                  }
            }
            filters={filters}
            onReset={reset}
            showReset={hasFilters}
            // UI revamp: the submission dates share a full-width second row, like the other list pages.
            dateRange={
              isAdvisor
                ? undefined
                : {
                    from: {
                      label: 'Submitted from',
                      value: values.submittedFrom,
                      onChange: (v) => setValue('submittedFrom', v),
                    },
                    to: {
                      label: 'Submitted to',
                      value: values.submittedTo,
                      onChange: (v) => setValue('submittedTo', v),
                    },
                  }
            }
          />
          {invalidRange ? (
            <InlineAlert severity="warning">
              The end date is before the start date. Change one of them to see the plans.
            </InlineAlert>
          ) : (
            <DataTable
              fill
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
          )}
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
