import { useState } from 'react';
import { Box, Button, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import HourglassTopOutlinedIcon from '@mui/icons-material/HourglassTopOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutlineOutlined';
import HighlightOffIcon from '@mui/icons-material/HighlightOff';
import dayjs from 'dayjs';
import {
  getSwapMarketOverview,
  listSwapMarketTerms,
  listSwapMatches,
  runSwapMatching,
} from '../../api/swapMarket';
import { getErrorMessage } from '../../api/http';
import {
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  PageContainer,
  PageHeader,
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
  completedHint,
  defaultTermId,
  isPast,
  runSummary,
  termLabel,
} from './swapMarketOptions';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });
const when = (date) => (date ? dayjs(date).format('D MMM YYYY, HH:mm') : '-');

// The mark before each student: confirmed, declined or left (the student who ended the match), or not confirmed.
const MEMBER_STATE = {
  confirmed: { icon: CheckCircleOutlineIcon, color: 'success.main', label: 'Confirmed' },
  declined: {
    icon: HighlightOffIcon,
    color: 'error.main',
    label: 'Declined the match or left the marketplace',
  },
  waiting: { icon: RemoveCircleOutlineIcon, color: 'text.disabled', label: 'Did not confirm' },
};

// One member of a match on one line: the mark, "58-1001 Sara Ali  group 1 -> 2".
function MemberLine({ member, pending }) {
  const {
    icon: Icon,
    color,
    label: doneLabel,
  } = MEMBER_STATE[member.state] ?? MEMBER_STATE.waiting;
  const label = member.state === 'waiting' && pending ? 'Not confirmed yet' : doneLabel;
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', whiteSpace: 'nowrap' }}>
      <Tooltip title={label}>
        <Icon fontSize="inherit" aria-label={label} sx={{ color }} />
      </Tooltip>
      <Box component="span" sx={mono}>
        {member.studentId ?? '-'}
      </Box>
      <Typography variant="body2" component="span">
        {member.fullName ?? ''}
      </Typography>
      <Typography variant="body2" component="span" color="text.secondary">
        {`group ${member.fromGroup} → ${member.toGroup}${member.autoAccepted ? ' · auto switch' : ''}`}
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
          <MemberLine
            key={`${row._id}-${member.studentId}-${member.fromGroup}`}
            member={member}
            pending={row.status === 'pending'}
          />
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
        wrapSub
      />
    ),
  },
];

// Sprint 3, Smart Swap Marketplace (SM-08): the Coordinator sees how automatic matching is doing in a term (four
// stat tiles) and every match the system found, filtered by status and type. "Run matching now" runs matching for
// the term at once instead of waiting for the 15-minute background run.
export default function SwapMarketPage() {
  const notify = useNotify();
  const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({
    term: '',
    status: '',
    type: '',
  });
  const [running, setRunning] = useState(false);

  const terms = useLoad(listSwapMarketTerms, 'swap-market-terms');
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
  const deadline = overview.data?.term?.swapDeadline;
  const deadlinePassed = isPast(deadline);
  const lastSweep = overview.data?.lastSweepAt;
  const stat = (value) => (overview.loading ? '…' : (value ?? 0));

  // Under the title: the term's swap deadline and when matching last ran.
  let deadlineText;
  if (overview.data && deadlinePassed) {
    deadlineText = `The swap deadline passed on ${when(deadline)}, so no new matches are made in this term.`;
  } else if (overview.data) {
    deadlineText = `Swap deadline ${when(deadline)} · matching runs every 15 minutes${
      lastSweep ? ` (last run ${dayjs(lastSweep).format('HH:mm')})` : ''
    }`;
  }

  // The term picker and "Run matching now", at the right end of the filter row.
  const controls = (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ alignItems: { sm: 'center' } }}
    >
      <TextField
        select
        size="small"
        label="Term"
        value={termId}
        onChange={(event) => setValue('term', event.target.value)}
        sx={{ minWidth: 180, '& .MuiOutlinedInput-root': { height: 34 } }}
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
        disabled={!termId || deadlinePassed}
        size="small"
        sx={{ whiteSpace: 'nowrap', flexShrink: 0, height: 34 }}
      >
        Run matching now
      </Button>
    </Stack>
  );

  return (
    <PageContainer>
      <PageHeader title="Swap marketplace" description={deadlineText} />

      {!termId ? (
        <EmptyState
          title="No terms yet"
          description="The marketplace opens once an administrator creates a term."
        />
      ) : (
        <Stack spacing={3}>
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
                hint={totals ? `Plus ${totals.onHold} in a pending match` : undefined}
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
                hint={totals ? completedHint(totals) : undefined}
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
            actions={controls}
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
      )}
    </PageContainer>
  );
}
