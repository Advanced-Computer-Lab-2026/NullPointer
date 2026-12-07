import { useState } from 'react';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import SyncAltIcon from '@mui/icons-material/SyncAlt';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import HourglassTopOutlinedIcon from '@mui/icons-material/HourglassTopOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import dayjs from 'dayjs';
import { getTerms } from '../../api/terms';
import { getSwapMarketOverview, listSwapMatches, runSwapMatching } from '../../api/swapMarket';
import { getErrorMessage } from '../../api/http';
import {
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';
import { TwoLines } from '../../components/StudentCells';
import useLoad from '../dashboard/useLoad';
import {
  MATCH_STATUS_OPTIONS,
  MATCH_TYPE_LABELS,
  MATCH_TYPE_OPTIONS,
  defaultTermId,
  netDemand,
  runSummary,
  signed,
  termLabel,
} from './swapMarketOptions';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });
const when = (date) => (date ? dayjs(date).format('D MMM YYYY, HH:mm') : '-');

const groupColumns = [
  {
    key: 'group',
    header: 'Group',
    render: (row) => (
      <TwoLines
        main={`Group ${row.groupNumber ?? '-'}`}
        sub={row.major ? `${row.major} · semester ${row.semester}` : undefined}
      />
    ),
  },
  { key: 'wantToLeave', header: 'Want to leave', align: 'right', render: (row) => row.wantToLeave },
  { key: 'wantToJoin', header: 'Want to join', align: 'right', render: (row) => row.wantToJoin },
  {
    key: 'net',
    header: 'Net demand',
    align: 'right',
    render: (row) => (
      <Typography
        variant="body2"
        component="span"
        sx={[
          mono,
          { fontWeight: 600, color: netDemand(row) > 0 ? 'warning.main' : 'text.secondary' },
        ]}
      >
        {signed(netDemand(row))}
      </Typography>
    ),
  },
  {
    key: 'inPendingMatch',
    header: 'In a pending match',
    align: 'right',
    render: (row) => row.inPendingMatch,
  },
  {
    key: 'moved',
    header: 'Moved out / in',
    align: 'right',
    render: (row) => `${row.movedOut} / ${row.movedIn}`,
  },
];

// One member of a match on one line: "58-1001 Sara Ali  1 -> 2 (#1)" with a tick when they confirmed.
function MemberLine({ member }) {
  const Icon = member.confirmed ? CheckCircleOutlineIcon : RadioButtonUncheckedIcon;
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', whiteSpace: 'nowrap' }}>
      <Icon
        fontSize="inherit"
        sx={{ color: member.confirmed ? 'success.main' : 'text.disabled' }}
      />
      <Box component="span" sx={mono}>
        {member.studentId ?? '-'}
      </Box>
      <Typography variant="body2" component="span">
        {member.fullName ?? ''}
      </Typography>
      <Typography variant="body2" component="span" color="text.secondary">
        {`group ${member.fromGroup} → ${member.toGroup} (choice #${member.rank}${member.autoAccepted ? ', auto' : ''})`}
      </Typography>
    </Stack>
  );
}

const matchColumns = [
  {
    key: 'createdAt',
    header: 'Found',
    render: (row) => (
      <Box component="span" sx={[mono, { whiteSpace: 'nowrap' }]}>
        {when(row.createdAt)}
      </Box>
    ),
  },
  {
    key: 'type',
    header: 'Type',
    render: (row) => (
      <TwoLines
        main={MATCH_TYPE_LABELS[row.type] ?? row.type}
        sub={`${row.members.length} students`}
      />
    ),
  },
  {
    key: 'members',
    header: 'Students and moves',
    render: (row) => (
      <Stack spacing={0.5}>
        {row.members.map((member) => (
          <MemberLine key={`${row._id}-${member.studentId}-${member.fromGroup}`} member={member} />
        ))}
      </Stack>
    ),
  },
  { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
  {
    key: 'ended',
    header: 'Ends or ended',
    render: (row) => (
      <TwoLines
        main={when(row.status === 'pending' ? row.expiresAt : (row.completedAt ?? row.endedAt))}
        sub={row.status === 'pending' ? 'Confirmation deadline' : (row.cancelReason ?? undefined)}
      />
    ),
  },
];

// Sprint 3, Smart Swap Marketplace (SM-08): the Coordinator sees how automatic matching is doing in a term, which
// groups students want to leave or join, and every match the system found. "Run matching now" runs it on demand.
export default function SwapMarketPage() {
  const notify = useNotify();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    term: '',
    status: '',
    type: '',
  });
  const [running, setRunning] = useState(false);

  const terms = useLoad(getTerms, 'terms');
  const termId = values.term || defaultTermId(terms.data);
  const overview = useLoad(() => getSwapMarketOverview(termId), `overview:${termId}`, {
    skip: !termId,
  });
  const matchParams = {
    term: termId,
    status: values.status || undefined,
    type: values.type || undefined,
    page,
  };
  const matches = useLoad(() => listSwapMatches(matchParams), JSON.stringify(matchParams), {
    skip: !termId,
  });

  if (terms.loading)
    return <LoadingState header={{ actions: 2 }} sections={['stats', 'table', 'table']} />;
  if (terms.error) return <ErrorState message={terms.error} onRetry={terms.reload} />;

  const runNow = async () => {
    setRunning(true);
    try {
      const result = await runSwapMatching(termId);
      notify.success(runSummary(result));
      overview.reload();
      matches.reload();
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const totals = overview.data?.totals;
  const lastSweep = overview.data?.lastSweepAt;
  const stat = (value) => (overview.loading ? '…' : (value ?? 0));

  return (
    <PageContainer>
      <PageHeader
        title="Swap marketplace"
        description="Students rank the groups they would move to; the system finds direct swaps and double switches."
        actions={
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              select
              size="small"
              label="Term"
              value={termId}
              onChange={(event) => setValue('term', event.target.value)}
              sx={{ minWidth: 200 }}
              disabled={!terms.data?.length}
            >
              {(terms.data ?? []).map((term) => (
                <MenuItem key={term._id} value={term._id}>
                  {termLabel(term)}
                </MenuItem>
              ))}
            </TextField>
            <Button
              variant="contained"
              startIcon={<AutorenewIcon />}
              onClick={runNow}
              loading={running}
              disabled={!termId}
            >
              Run matching now
            </Button>
          </Stack>
        }
      />

      {!termId ? (
        <EmptyState
          title="No terms yet"
          description="The marketplace opens once an administrator creates a term."
        />
      ) : (
        <Stack spacing={4}>
          <SectionCard
            title="This term at a glance"
            icon={InsightsOutlinedIcon}
            description={
              overview.data
                ? `Swap deadline ${when(overview.data.term.swapDeadline)}. Matching also runs by itself every 15 minutes${
                    lastSweep ? `; last run ${when(lastSweep)}` : ''
                  }.`
                : undefined
            }
          >
            {overview.error ? (
              <ErrorState message={overview.error} onRetry={overview.reload} />
            ) : (
              <Box
                sx={{
                  display: 'grid',
                  gap: 2,
                  gridTemplateColumns: {
                    xs: '1fr',
                    sm: 'repeat(2, minmax(0, 1fr))',
                    lg: 'repeat(4, minmax(0, 1fr))',
                  },
                }}
              >
                <StatCard
                  label="Searching"
                  value={stat(totals?.searching)}
                  hint={totals ? `${totals.onHold} more waiting on a match` : undefined}
                  icon={PersonSearchOutlinedIcon}
                  tone="info"
                />
                <StatCard
                  label="Pending matches"
                  value={stat(totals?.pendingMatches)}
                  hint="Waiting for students to confirm"
                  icon={HourglassTopOutlinedIcon}
                  tone="warning"
                />
                <StatCard
                  label="Completed swaps"
                  value={stat(totals?.completedMatches)}
                  hint={
                    totals
                      ? `${totals.completedDirect} direct, ${totals.completedCycles} double switches`
                      : undefined
                  }
                  icon={TaskAltOutlinedIcon}
                  tone="success"
                />
                <StatCard
                  label="Students moved"
                  value={stat(totals?.studentsMoved)}
                  hint={
                    totals
                      ? `${totals.cancelledMatches} cancelled, ${totals.expiredMatches} expired`
                      : undefined
                  }
                  icon={PeopleAltOutlinedIcon}
                  tone="primary"
                />
              </Box>
            )}
          </SectionCard>

          <SectionCard
            title="Demand by group"
            icon={GroupsOutlinedIcon}
            description="Groups with a positive net demand are wanted by more students than want to leave them."
            flush
          >
            <DataTable
              columns={groupColumns}
              rows={overview.data?.groups ?? []}
              getRowId={(row) => row.templateId}
              loading={overview.loading}
              error={overview.error}
              onRetry={overview.reload}
              dense
              emptyTitle="No marketplace activity yet"
              emptyDescription="Groups appear here once students join the marketplace in this term."
            />
          </SectionCard>

          <SectionCard
            title="Matches"
            icon={SyncAltIcon}
            description="Every match the system found, newest first."
            flush
          >
            <Stack spacing={1.5}>
              <FilterBar
                filters={[
                  {
                    name: 'status',
                    label: 'Status',
                    value: values.status,
                    onChange: (v) => setValue('status', v),
                    options: MATCH_STATUS_OPTIONS,
                  },
                  {
                    name: 'type',
                    label: 'Type',
                    value: values.type,
                    onChange: (v) => setValue('type', v),
                    options: MATCH_TYPE_OPTIONS,
                  },
                ]}
                showReset={hasFilters && Boolean(values.status || values.type)}
                onReset={() => {
                  reset();
                  if (values.term) setValue('term', values.term);
                }}
              />
              <DataTable
                columns={matchColumns}
                rows={matches.data?.items ?? []}
                getRowId={(row) => row._id}
                loading={matches.loading}
                error={matches.error}
                onRetry={matches.reload}
                meta={matches.data?.meta}
                onPageChange={setPage}
                emptyTitle={
                  values.status || values.type ? 'No matches with these filters' : 'No matches yet'
                }
                emptyDescription="Matches appear here as soon as the system pairs students who want each other's groups."
              />
            </Stack>
          </SectionCard>
        </Stack>
      )}
    </PageContainer>
  );
}
