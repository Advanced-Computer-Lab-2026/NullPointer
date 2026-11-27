import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  ButtonBase,
  Chip,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material';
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
  SectionGrid,
  StatusChip,
  recordCount,
  useUrlListState,
} from '../../ui';
import { humanise } from '../../ui/statusTone';
import { TwoLines, WorkflowCell } from '../../components/StudentCells';
import PendingWorkStats from './PendingWorkStats';
import useLoad from './useLoad';
import usePendingWorkSummary from './usePendingWorkSummary';
import DonutSmallOutlinedIcon from '@mui/icons-material/DonutSmallOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';

const EMPTY_FILTERS = {
  q: '',
  studentType: '',
  workflowStatus: '',
  blockingStep: '',
  requestType: '',
  advisor: '',
  blocked: '',
  awaiting: '',
};
const NO_ADVISOR = 'none';
const SEARCH_MAX_LENGTH = 100;
const SWAP_COMPLETED = WORKFLOW_STATUSES.find((s) => s === 'Swap Completed');
const GROUPS = [
  { value: 'studentType', label: 'Student type' },
  { value: 'requestType', label: 'Request type' },
  { value: 'advisor', label: 'Advisor' },
];
const DEFAULT_GROUP = 'requestType';
const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });
const advisorKey = (advisorId) => advisorId ?? NO_ADVISOR;
const flag = (value) => (value === 'true' || value === 'false' ? value : undefined);

// A block per student type: its counts, then each workflow status as a chip with its count. A chip filters the
// students list to that status (and that type); students with no status yet are a plain line.
function StudentTypeBlocks({ groups, onPick }) {
  if (!groups?.length)
    return <EmptyState title="No students yet" description="Student counts by type appear here." />;
  return (
    <Stack spacing={2.5}>
      {groups.map((group) => {
        const statuses = (group.statuses ?? []).filter((s) => s.status || s.count > 0);
        return (
          <Stack key={group.key} spacing={1}>
            <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
              {group.label}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {group.students} students, {group.blocked} blocked, {group.awaitingAction} awaiting
              action
            </Typography>
            {statuses.length ? (
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
                {statuses.map((s) =>
                  s.status ? (
                    <ButtonBase
                      key={s.status}
                      onClick={() => onPick(group.key, s.status)}
                      aria-label={`Show ${group.label.toLowerCase()} in ${humanise(s.status)}`}
                      sx={{ borderRadius: 1, gap: 0.75 }}
                    >
                      <StatusChip status={s.status} />
                      <Typography variant="body2" component="span" sx={mono}>
                        × {s.count}
                      </Typography>
                    </ButtonBase>
                  ) : (
                    <Typography key="no-status" variant="body2" color="text.secondary">
                      No status yet × {s.count}
                    </Typography>
                  ),
                )}
              </Stack>
            ) : (
              <Typography variant="body2" color="text.secondary">
                No students of this type yet.
              </Typography>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}

// "n awaiting" with a tooltip listing each awaiting request and its status; "-" when nothing is awaiting action.
function AwaitingRequests({ requests }) {
  const awaiting = (requests ?? []).filter((r) => r.awaitingAction);
  if (!awaiting.length) return '-';
  return (
    <Tooltip
      title={
        <Stack component="span" spacing={0.25}>
          {awaiting.map((r) => (
            <span key={r.key}>
              {r.label}: {humanise(r.status)}
            </span>
          ))}
        </Stack>
      }
    >
      <Chip size="small" color="warning" variant="outlined" tabIndex={0} label={`${awaiting.length} awaiting`} />
    </Tooltip>
  );
}

// REQ-122: what is waiting across all students. Tiles on top (each a shortcut that filters the students), then the
// students list beside one breakdown at a time (by student type, request type or advisor; `group` in the URL).
// Every number is derived by the server; nothing here edits a status.
// Students and Breakdown sit side by side only on extra-large screens; below that the students table
// would have to scroll sideways, so the breakdown stacks under it instead.
function Sections({ sideBySide, children }) {
  return sideBySide ? <SectionGrid>{children}</SectionGrid> : <Stack spacing={4}>{children}</Stack>;
}

export default function PendingWorkPage() {
  const sideBySide = useMediaQuery('(min-width:1536px)'); // the theme's xl breakpoint
  const navigate = useNavigate();
  const summary = usePendingWorkSummary();
  const [searchParams, setSearchParams] = useSearchParams();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState(EMPTY_FILTERS);
  const group = GROUPS.some((g) => g.value === searchParams.get('group'))
    ? searchParams.get('group')
    : DEFAULT_GROUP;
  const params = {
    studentType: values.studentType || undefined,
    workflowStatus: values.workflowStatus || undefined,
    blockingStep: values.blockingStep || undefined,
    requestType: values.requestType || undefined,
    advisor: values.advisor || undefined,
    blocked: flag(values.blocked),
    awaiting: flag(values.awaiting),
    q: values.q?.trim().slice(0, SEARCH_MAX_LENGTH) || undefined,
    page,
  };
  const students = useLoad(() => listPendingWorkStudents(params), JSON.stringify(params));
  const rows = students.data?.items ?? [];

  // Several filters at once (one URL update, so none is lost), back to page 1.
  const patch = (changes) =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  const setGroup = (_event, value) => {
    if (!value) return;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === DEFAULT_GROUP) next.delete('group');
        else next.set('group', value);
        return next;
      },
      { replace: true },
    );
  };
  // A tile link: the same page with only that filter set (the breakdown choice is kept).
  const tileLink = (filter) => {
    const next = new URLSearchParams();
    if (searchParams.get('group')) next.set('group', searchParams.get('group'));
    for (const [key, value] of Object.entries(filter)) next.set(key, value);
    const search = next.toString();
    return { search: search ? `?${search}` : '' };
  };
  const tileLinks = {
    students: tileLink({}),
    blocked: tileLink({ blocked: 'true' }),
    awaitingAction: tileLink({ awaiting: 'true' }),
    completedSwaps: tileLink({ workflowStatus: SWAP_COMPLETED }),
  };

  const data = summary.data;
  const studentTypes = data?.byStudentType ?? [];
  const requestTypes = data?.byRequestType ?? [];
  const advisors = data?.byAdvisor ?? [];
  const requestTypeLabel = Object.fromEntries(requestTypes.map((r) => [r.key, r.label]));

  // `shape`: the skeleton of that view while the summary loads (stat tiles, blocks of chips, or a table).
  const summaryView = (render, shape = { kind: 'table', rows: 4, columns: 3 }) => {
    if (summary.loading)
      return <LoadingState variant="sections" sections={[{ ...shape, title: false }]} />;
    if (summary.error) return <ErrorState message={summary.error} onRetry={summary.reload} />;
    return render();
  };

  const requestTypeColumns = [
    { key: 'label', header: 'Request type' },
    { key: 'awaitingAction', header: 'Awaiting', align: 'right' },
    { key: 'completed', header: 'Completed', align: 'right' },
  ];
  const advisorColumns = [
    {
      key: 'name',
      header: 'Advisor',
      render: (row) =>
        row.advisorId ? <TwoLines main={row.name} sub={row.email} breakSub /> : 'Unassigned',
    },
    { key: 'students', header: 'Students', align: 'right' },
    { key: 'blocked', header: 'Blocked', align: 'right' },
    { key: 'awaitingAction', header: 'Awaiting', align: 'right' },
  ];
  const studentColumns = [
    {
      key: 'student',
      header: 'Student',
      render: (row) => (
        <TwoLines
          main={row.fullName}
          sub={
            <>
              <Box component="span" sx={mono}>
                {row.studentId}
              </Box>
              {/* the student type shares this cell so the table fits beside the breakdown without scrolling */}
              {` · ${ROLE_LABELS[row.studentType] ?? row.studentType ?? '-'}`}
            </>
          }
        />
      ),
    },
    {
      key: 'workflowStatus',
      header: 'Workflow status and blocking step',
      render: (row) => (
        <WorkflowCell
          status={row.workflowStatus}
          blockingStep={
            row.blockingStep && row.blockingStep !== BLOCKING_STEP_NONE ? row.blockingStep : undefined
          }
        />
      ),
    },
    {
      key: 'advisor',
      header: 'Advisor',
      // normal students have no advisor, so only advising students show "Unassigned"
      render: (row) =>
        row.advisor?.name ? (
          <TwoLines main={row.advisor.name} sub={row.advisor.email} breakSub />
        ) : row.studentType === ROLES.ADVISING_STUDENT ? (
          'Unassigned'
        ) : (
          '-'
        ),
    },
    {
      key: 'requests',
      header: 'Awaiting requests',
      render: (row) => <AwaitingRequests requests={row.requests} />,
    },
  ];

  const filters = [
    {
      name: 'workflowStatus',
      label: 'Workflow status',
      value: values.workflowStatus,
      onChange: (v) => setValue('workflowStatus', v),
      options: WORKFLOW_STATUSES,
      primary: true,
    },
    {
      name: 'blockingStep',
      label: 'Blocking step',
      value: values.blockingStep,
      onChange: (v) => setValue('blockingStep', v),
      options: [{ value: BLOCKING_STEP_NONE, label: 'Not blocked' }, ...BLOCKING_STEPS],
      primary: true,
    },
    {
      name: 'studentType',
      label: 'Student type',
      value: values.studentType,
      onChange: (v) => setValue('studentType', v),
      options: studentTypes.map((t) => ({ value: t.key, label: t.label })),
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
    {
      name: 'blocked',
      label: 'Blocked',
      value: values.blocked,
      onChange: (v) => setValue('blocked', v),
      options: [{ value: 'true', label: 'Only blocked' }],
    },
    {
      name: 'awaiting',
      label: 'Awaiting action',
      value: values.awaiting,
      onChange: (v) => setValue('awaiting', v),
      options: [{ value: 'true', label: 'Only awaiting action' }],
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

  const breakdown = {
    studentType: () =>
      summaryView(
        () => (
          <StudentTypeBlocks
            groups={studentTypes}
            onPick={(studentType, workflowStatus) => patch({ studentType, workflowStatus })}
          />
        ),
        { kind: 'details', rows: 2 },
      ),
    requestType: () =>
      summaryView(() => (
        <DataTable
          dense
          columns={requestTypeColumns}
          rows={requestTypes}
          getRowId={(row) => row.key}
          onRowClick={(row) => setValue('requestType', row.key)}
          emptyTitle="No requests yet"
          emptyDescription="Swap, slot-change and extra-hours requests are counted here."
        />
      )),
    advisor: () =>
      summaryView(() => (
        <DataTable
          dense
          columns={advisorColumns}
          rows={advisors}
          getRowId={(row) => advisorKey(row.advisorId)}
          onRowClick={(row) => setValue('advisor', advisorKey(row.advisorId))}
          emptyTitle="No advising students yet"
          emptyDescription="Advisors and their advising students are counted here."
        />
      )),
  };
  const breakdownHint = {
    studentType: 'Select a status to list those students.',
    requestType: 'Select a row to list the students waiting on it.',
    advisor: "Select a row to list that advisor's students.",
  };

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Pending work"
        description="Where students are blocked and which requests are waiting, by type and by advisor."
        count={recordCount({
          loading: students.loading,
          meta: students.data?.meta,
          rows: students.data?.items,
          noun: 'student',
        })}
      />
      <Stack spacing={4}>
        {/* The totals sit straight under the title; each tile filters the students list. */}
        {summaryView(
          () => (
            <PendingWorkStats totals={data?.totals} links={tileLinks} />
          ),
          { kind: 'stats', count: 4 },
        )}
        <Sections sideBySide={sideBySide}>
          <SectionCard icon={PeopleAltOutlinedIcon} title="Students" description="Select a student to open their details.">
            <Stack spacing={2}>
              <FilterBar
                search={{
                  value: values.q,
                  onChange: (v) => setValue('q', v),
                  placeholder: 'Search by student ID or name',
                }}
                filters={filters}
                showReset={hasFilters}
                onReset={reset}
              />
              <DataTable
                fill
                dense
                columns={studentColumns}
                rows={rows}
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
          <SectionCard icon={DonutSmallOutlinedIcon} title="Breakdown" description={breakdownHint[group]}>
            <Stack spacing={2}>
              <ToggleButtonGroup
                size="small"
                exclusive
                fullWidth
                value={group}
                onChange={setGroup}
                aria-label="Break down by"
              >
                {GROUPS.map((g) => (
                  <ToggleButton key={g.value} value={g.value}>
                    {g.label}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
              {breakdown[group]()}
            </Stack>
          </SectionCard>
        </Sections>
      </Stack>
    </PageContainer>
  );
}
