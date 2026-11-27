import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import dayjs from 'dayjs';
import { listExtraHoursRequests } from '../../api/extraHours';
import { getAdvisorDropdownData } from '../../api/advisor';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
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
import { formatEgp } from './formatEgp';
import useRemoteData from './useRemoteData';
import {
  DECISION_OPTIONS,
  SETTLEMENT_NOT_STARTED,
  SETTLEMENT_OPTION_OPTIONS,
  SETTLEMENT_STATUS_OPTIONS,
  settlementOptionLabel,
} from './extraHoursOptions';

const EMPTY_FILTERS = { q: '', advisor: '', status: '', option: '', settlement: '' };
// a student ID is digits and a dash (64-12345); part of one is allowed while searching
const STUDENT_ID_SEARCH = /^[\d-]{1,10}$/;

// What each role sees on this page (REQ-095).
const VIEWS = {
  [ROLES.COORDINATOR]: {
    title: 'Extra-hours requests',
    description:
      'All extra credit hour requests made by advisors, with their decision and settlement status.',
    basePath: '/extra-hours-requests',
    search: true,
    advisorFilter: true,
    emptyDescription: "Requests made by advisors from a student's page appear here.",
  },
  [ROLES.ADVISOR]: {
    title: 'Extra-hours requests',
    description:
      'Extra credit hour requests for your advising students, with the Coordinator decision and settlement status.',
    basePath: '/extra-hours-requests',
    search: true,
    advisorFilter: false,
    emptyDescription: "Requests you make from an advising student's page appear here.",
  },
  [ROLES.ADVISING_STUDENT]: {
    title: 'My extra-hours requests',
    description:
      'Extra credit hours your advisor requested for you, with the Coordinator decision and payment status.',
    basePath: '/my-extra-hours-requests',
    search: false,
    advisorFilter: false,
    emptyDescription:
      'When your advisor requests extra credit hours for you, the request appears here.',
  },
};

// REQ-084: the Coordinator sees every extra-hours request, one page at a time, and opens one for its details.
// REQ-085: search by student ID (the server searches). REQ-086: filter by requesting Advisor, decision, settlement
// option and settlement status. REQ-095: Advisors see their students' requests, advising students their own.
export default function ExtraHoursRequestsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const view = VIEWS[user?.role] ?? VIEWS[ROLES.COORDINATOR];
  const isStudent = user?.role === ROLES.ADVISING_STUDENT;
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const [advisorOptions, setAdvisorOptions] = useState([]);

  // the Advisors for the "Requesting advisor" filter (Coordinator only); if this fails the list still works
  useEffect(() => {
    if (!view.advisorFilter) return undefined;
    let ignore = false;
    getAdvisorDropdownData()
      .then((data) => {
        if (ignore) return;
        setAdvisorOptions(
          (data?.advisors ?? [])
            .map((a) => ({ value: String(a._id), label: a.fullName }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        );
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [view.advisorFilter]);

  const studentId = view.search ? values.q.trim() : '';
  const invalidStudentId = studentId !== '' && !STUDENT_ID_SEARCH.test(studentId);
  const params = {
    page,
    studentId: studentId || undefined,
    advisorId: (view.advisorFilter && values.advisor) || undefined,
    status: values.status || undefined,
    settlementOption: values.option || undefined,
    settlementStatus: values.settlement || undefined,
  };
  const { data, loading, error, reload } = useRemoteData(
    () => (invalidStudentId ? { items: [], meta: null } : listExtraHoursRequests(params)),
    JSON.stringify({ ...params, invalidStudentId }),
  );

  const columns = [
    !isStudent && {
      key: 'student',
      header: 'Student',
      render: (r) => `${r.student?.fullName} (${r.student?.studentId})`,
    },
    isStudent && { key: 'term', header: 'Term', render: (r) => r.term?.label ?? '—' },
    isStudent && {
      key: 'courses',
      header: 'Courses',
      render: (r) => r.courses.map((c) => c.courseCode).join(', ') || '—',
    },
    { key: 'advisor', header: 'Requesting advisor', render: (r) => r.advisor?.fullName ?? '—' },
    { key: 'totalHours', header: 'Extra hours' },
    { key: 'totalCost', header: 'Total cost', render: (r) => formatEgp(r.totalCost) },
    { key: 'status', header: 'Decision', render: (r) => <StatusChip status={r.status} /> },
    {
      key: 'settlementOption',
      header: 'Settlement option',
      render: (r) => settlementOptionLabel(r.settlement?.option),
    },
    {
      key: 'settlement',
      header: 'Settlement status',
      render: (r) => <StatusChip status={r.settlement?.status ?? SETTLEMENT_NOT_STARTED} />,
    },
    {
      key: 'createdAt',
      header: 'Submitted',
      render: (r) => dayjs(r.createdAt).format('D MMM YYYY'),
    },
  ].filter(Boolean);

  const filters = [
    view.advisorFilter && {
      name: 'advisor',
      label: 'Requesting advisor',
      value: values.advisor,
      onChange: (v) => setValue('advisor', v),
      options: advisorOptions,
    },
    {
      name: 'status',
      label: 'Decision',
      value: values.status,
      onChange: (v) => setValue('status', v),
      options: DECISION_OPTIONS,
    },
    {
      name: 'option',
      label: 'Settlement option',
      value: values.option,
      onChange: (v) => setValue('option', v),
      options: SETTLEMENT_OPTION_OPTIONS,
    },
    {
      name: 'settlement',
      label: 'Settlement status',
      value: values.settlement,
      onChange: (v) => setValue('settlement', v),
      options: SETTLEMENT_STATUS_OPTIONS,
    },
  ].filter(Boolean);

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        count={recordCount({
          loading,
          meta: data?.meta,
          rows: data?.items,
          noun: 'request',
        })}
        title={view.title}
        description={view.description}
      />
      <SectionCard>
        <Stack spacing={2}>
          <FilterBar
            search={
              view.search
                ? {
                    value: values.q,
                    onChange: (v) => setValue('q', v),
                    placeholder: 'Search by student ID, like 64-12345',
                  }
                : undefined
            }
            filters={filters}
            // Every filter sits next to the search, so there is no "Filters" button (UI revamp).
            visibleCount={filters.length}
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
            onRowClick={(row) => navigate(`${view.basePath}/${row.id}`)}
            emptyTitle={hasFilters ? 'No requests match these filters' : 'No extra-hours requests'}
            emptyDescription={
              hasFilters
                ? 'Change the search or filters, or clear them to see every request.'
                : view.emptyDescription
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
