import { useNavigate } from 'react-router-dom';
import { Box, Button, Stack, Typography } from '@mui/material';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';
import { listPendingWorkStudents } from '../../api/dashboard';
import {
  BLOCKING_STEPS,
  BLOCKING_STEP_NONE,
  ROLES,
  ROLE_LABELS,
  WORKFLOW_STATUSES,
} from '../../utils/constants';
import {
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useUrlListState,
} from '../../ui';
import PendingWorkStats from './PendingWorkStats';
import useLoad from './useLoad';
import usePendingWorkSummary from './usePendingWorkSummary';

const EMPTY_FILTERS = {
  studentType: '',
  workflowStatus: '',
  blockingStep: '',
  requestType: '',
  advisor: '',
};
const NO_ADVISOR = 'none';
const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });
const advisorKey = (advisorId) => advisorId ?? NO_ADVISOR;

// A block per student type: its counts, then each workflow status as a chip with its count.
function StudentTypeBlocks({ groups }) {
  if (!groups?.length)
    return <EmptyState title="No students yet" description="Student counts by type appear here." />;
  return (
    <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' } }}>
      {groups.map((group) => (
        <Stack key={group.key} spacing={1}>
          <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
            {group.label}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {group.students} students, {group.blocked} blocked, {group.awaitingAction} awaiting
            action
          </Typography>
          {group.statuses?.length ? (
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
              {group.statuses.map((s) => (
                <Stack key={s.status} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  <StatusChip status={s.status} />
                  <Typography variant="body2" sx={mono}>
                    × {s.count}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          ) : (
            <Typography variant="body2" color="text.secondary">
              No students of this type yet.
            </Typography>
          )}
        </Stack>
      ))}
    </Box>
  );
}

// The requests a student is waiting on, as chips; "-" when nothing is awaiting action.
function AwaitingRequests({ requests }) {
  const awaiting = (requests ?? []).filter((r) => r.awaitingAction);
  if (!awaiting.length) return '-';
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
      {awaiting.map((r) => (
        <StatusChip key={r.key} status={r.status} label={r.label} />
      ))}
    </Stack>
  );
}

// REQ-122: what is waiting across all students: totals, by student type, by request type, by advisor, then the
// students themselves. Clicking a request type or advisor row filters the students list below.
export default function PendingWorkPage() {
  const navigate = useNavigate();
  const summary = usePendingWorkSummary();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const params = {
    studentType: values.studentType || undefined,
    workflowStatus: values.workflowStatus || undefined,
    blockingStep: values.blockingStep || undefined,
    requestType: values.requestType || undefined,
    advisor: values.advisor || undefined,
    page,
  };
  const students = useLoad(() => listPendingWorkStudents(params), JSON.stringify(params));

  const data = summary.data;
  const studentTypes = data?.byStudentType ?? [];
  const requestTypes = data?.byRequestType ?? [];
  const advisors = data?.byAdvisor ?? [];
  const requestTypeLabel = Object.fromEntries(requestTypes.map((r) => [r.key, r.label]));

  // `shape`: the skeleton of that section while the summary loads (stat tiles, blocks of chips, or a table).
  const summaryView = (render, shape = { kind: 'table', rows: 4, columns: 3 }) => {
    if (summary.loading)
      return <LoadingState variant="sections" sections={[{ ...shape, title: false }]} />;
    if (summary.error) return <ErrorState message={summary.error} onRetry={summary.reload} />;
    return render();
  };

  const requestTypeColumns = [
    { key: 'label', header: 'Request type' },
    { key: 'awaitingAction', header: 'Awaiting action', align: 'right' },
    { key: 'completed', header: 'Completed', align: 'right' },
  ];
  const advisorColumns = [
    {
      key: 'name',
      header: 'Advisor',
      render: (row) =>
        row.advisorId ? (
          <Box>
            <Typography variant="body2">{row.name}</Typography>
            {row.email && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                {row.email}
              </Typography>
            )}
          </Box>
        ) : (
          'Unassigned'
        ),
    },
    { key: 'students', header: 'Advising students', align: 'right' },
    { key: 'blocked', header: 'Blocked', align: 'right' },
    { key: 'awaitingAction', header: 'Awaiting action', align: 'right' },
  ];
  const studentColumns = [
    {
      key: 'studentId',
      header: 'Student ID',
      render: (row) => (
        <Box component="span" sx={mono}>
          {row.studentId}
        </Box>
      ),
    },
    { key: 'fullName', header: 'Name' },
    {
      key: 'studentType',
      header: 'Type',
      render: (row) => ROLE_LABELS[row.studentType] ?? row.studentType ?? '-',
    },
    {
      key: 'workflowStatus',
      header: 'Workflow status',
      render: (row) => (row.workflowStatus ? <StatusChip status={row.workflowStatus} /> : '-'),
    },
    {
      key: 'blockingStep',
      header: 'Blocking step',
      render: (row) =>
        row.blockingStep && row.blockingStep !== BLOCKING_STEP_NONE ? row.blockingStep : '-',
    },
    {
      key: 'advisor',
      header: 'Advisor',
      // normal students have no advisor, so only advising students show "Unassigned"
      render: (row) =>
        row.advisor?.name ?? (row.studentType === ROLES.ADVISING_STUDENT ? 'Unassigned' : '-'),
    },
    {
      key: 'requests',
      header: 'Awaiting requests',
      render: (row) => <AwaitingRequests requests={row.requests} />,
    },
  ];

  const filters = [
    {
      name: 'studentType',
      label: 'Student type',
      value: values.studentType,
      onChange: (v) => setValue('studentType', v),
      options: studentTypes.map((t) => ({ value: t.key, label: t.label })),
    },
    {
      name: 'workflowStatus',
      label: 'Workflow status',
      value: values.workflowStatus,
      onChange: (v) => setValue('workflowStatus', v),
      options: WORKFLOW_STATUSES,
    },
    {
      name: 'blockingStep',
      label: 'Blocking step',
      value: values.blockingStep,
      onChange: (v) => setValue('blockingStep', v),
      options: [{ value: BLOCKING_STEP_NONE, label: 'Not blocked' }, ...BLOCKING_STEPS],
    },
    {
      name: 'requestType',
      label: 'Request type',
      value: values.requestType,
      onChange: (v) => setValue('requestType', v),
      options: requestTypes.map((r) => ({ value: r.key, label: r.label })),
    },
    {
      name: 'advisor',
      label: 'Advisor',
      value: values.advisor,
      onChange: (v) => setValue('advisor', v),
      options: advisors.map((a) => ({
        value: advisorKey(a.advisorId),
        label: a.advisorId ? a.name : 'Unassigned',
      })),
    },
  ];
  // keep a value from the URL selectable before the summary (and its options) has loaded
  for (const filter of filters) {
    if (
      filter.value &&
      !filter.options.some((o) => (typeof o === 'string' ? o : o.value) === filter.value)
    ) {
      const label =
        filter.name === 'requestType'
          ? (requestTypeLabel[filter.value] ?? filter.value)
          : filter.value === NO_ADVISOR
            ? 'Unassigned'
            : filter.value;
      filter.options = [...filter.options, { value: filter.value, label }];
    }
  }

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Pending work"
        description="Where students are blocked and which requests are waiting, by type and by advisor."
      />
      <SectionCard title="Overview">
        {summaryView(
          () => (
            <PendingWorkStats totals={data?.totals} />
          ),
          { kind: 'stats', count: 4 },
        )}
      </SectionCard>
      <SectionCard
        title="By student type"
        description="Each workflow status with the number of students in it."
      >
        {summaryView(
          () => (
            <StudentTypeBlocks groups={studentTypes} />
          ),
          { kind: 'details', rows: 2 },
        )}
      </SectionCard>
      <SectionCard
        title="By request type"
        description="Select a row to list the students waiting on it."
        flush
      >
        {summaryView(() => (
          <DataTable
            dense
            columns={requestTypeColumns}
            rows={requestTypes}
            getRowId={(row) => row.key}
            onRowClick={(row) => setValue('requestType', row.key)}
            emptyTitle="No requests yet"
            emptyDescription="Swap, slot-change and extra-hours requests are counted here."
          />
        ))}
      </SectionCard>
      <SectionCard
        title="By advisor"
        description="Select a row to list that advisor's students."
        flush
      >
        {summaryView(() => (
          <DataTable
            dense
            columns={advisorColumns}
            rows={advisors}
            getRowId={(row) => advisorKey(row.advisorId)}
            onRowClick={(row) => setValue('advisor', advisorKey(row.advisorId))}
            emptyTitle="No advising students yet"
            emptyDescription="Advisors and their advising students are counted here."
          />
        ))}
      </SectionCard>
      <SectionCard title="Students" description="Select a student to open their details.">
        <Stack spacing={2}>
          <FilterBar filters={filters} showReset={hasFilters} onReset={reset} />
          <DataTable
            columns={studentColumns}
            rows={students.data?.items ?? []}
            loading={students.loading}
            error={students.error}
            onRetry={students.reload}
            meta={students.data?.meta}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/students/${row.id}`)}
            emptyTitle={hasFilters ? 'No students match these filters' : 'No students yet'}
            emptyDescription={
              hasFilters
                ? 'Try another filter, or clear the filters to see every student.'
                : 'Students appear here once they are added to the system.'
            }
            emptyAction={
              hasFilters ? (
                <Button startIcon={<FilterAltOffOutlinedIcon />} onClick={reset}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </Stack>
      </SectionCard>
    </PageContainer>
  );
}
