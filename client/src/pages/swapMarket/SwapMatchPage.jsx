import { useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Box,
  Button,
  FormControlLabel,
  Radio,
  RadioGroup,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import EastOutlinedIcon from '@mui/icons-material/EastOutlined';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import CalendarViewWeekOutlinedIcon from '@mui/icons-material/CalendarViewWeekOutlined';
import { getErrorMessage } from '../../api/http';
import { confirmSwapMatch, declineSwapMatch, getMySwapMatch } from '../../api/swapMarket';
import WeeklySchedule from '../../components/WeeklySchedule';
import { toScheduleSessions } from '../../utils/swapSessions';
import {
  ConfirmDialog,
  ErrorState,
  FormDialog,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  useNotify,
} from '../../ui';
import useLoad from '../dashboard/useLoad';
import { groupLabel, timeLeft, typeLabel, weekHint, when } from './studentSwapOptions';

const MINUTE = 60 * 1000;

// The current time, refreshed every minute, for the countdown.
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const TYPE_HINT = {
  direct: 'You and one student exchange groups',
  cycle3: 'Three students move at once',
};

// One line under the title: where the match stands and what the student has to do.
function statusLine(data, me) {
  if (data.status === 'completed')
    return `Everyone confirmed. You moved on ${when(data.completedAt)}.`;
  if (data.status === 'cancelled' || data.status === 'expired') {
    return (
      data.cancelReason ||
      (data.status === 'expired' ? 'Time ran out.' : 'The match was cancelled.')
    );
  }
  if (me.confirmed) {
    const left = data.membersCount - data.confirmedCount;
    return `You confirmed. Waiting for ${left} more student${left === 1 ? '' : 's'}; you all move together.`;
  }
  return 'Confirm to move, or decline to keep your group. Nothing changes until everyone confirms.';
}

// Sprint 3, Smart Swap Marketplace, SM-04: the match the system found for the student. The header says the status and
// holds the buttons; four tiles say where they are, where they would go, how long they have and what kind of swap it
// is; under them the week of either group. The other students stay anonymous (as in REQ-036). Declining cancels the
// match for everyone; the student chooses whether to keep searching.
export default function SwapMatchPage() {
  const { id } = useParams();
  const notify = useNotify();
  const now = useNow();
  const match = useLoad(() => getMySwapMatch(id), `swap-match:${id}`);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [keepSearching, setKeepSearching] = useState('yes');
  const [week, setWeek] = useState('next');

  if (match.loading) {
    return <LoadingState header={{ meta: 2, actions: 2 }} sections={['details', 'timetable']} />;
  }
  if (match.error) {
    return (
      <PageContainer>
        <PageHeader title="Swap match" />
        <ErrorState
          title="Could not load this match"
          message={match.error}
          onRetry={match.reload}
        />
      </PageContainer>
    );
  }

  const data = match.data;
  const me = data.me;
  const pending = data.status === 'pending';

  const confirm = async () => {
    setConfirming(true);
    try {
      const result = await confirmSwapMatch(id);
      notify.success(
        result?.status === 'completed'
          ? `Everyone confirmed. You are now in group ${me.toGroup}`
          : 'You confirmed. We wait for the other students',
      );
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setConfirming(false);
      setConfirmOpen(false);
      match.reload();
    }
  };

  const decline = async () => {
    setDeclining(true);
    try {
      const result = await declineSwapMatch(id, { keepSearching: keepSearching === 'yes' });
      notify.success(
        result?.entryStatus === 'searching'
          ? 'You declined the match. We keep searching for you'
          : 'You declined the match and left the swap marketplace',
      );
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setDeclining(false);
      setDeclineOpen(false);
      match.reload();
    }
  };

  let actions = null;
  if (pending) {
    actions = (
      <>
        <Button color="error" variant="outlined" onClick={() => setDeclineOpen(true)}>
          Decline
        </Button>
        {!me.confirmed && (
          <Button variant="contained" onClick={() => setConfirmOpen(true)}>
            Confirm swap
          </Button>
        )}
      </>
    );
  } else if (data.status === 'completed') {
    actions = (
      <Button component={RouterLink} to="/my-schedule" variant="contained">
        Open my schedule
      </Button>
    );
  } else {
    actions = (
      <Button component={RouterLink} to="/swap-market" variant="outlined">
        Open my swap
      </Button>
    );
  }

  let timeTile;
  if (pending) {
    timeTile = {
      label: 'Time to answer',
      value: timeLeft(data.expiresAt, now).replace(' left', ''),
      hint: `Until ${when(data.expiresAt)}`,
      tone: 'warning',
    };
  } else if (data.status === 'completed') {
    timeTile = { label: 'Moved on', value: 'Done', hint: when(data.completedAt), tone: 'success' };
  } else {
    timeTile = {
      label: 'Time to answer',
      value: data.status === 'expired' ? 'Expired' : 'Closed',
      hint: 'Nobody moved',
      tone: 'error',
    };
  }

  const groups = data.groups;
  const shown = groups ? (week === 'next' ? groups.next : groups.current) : null;

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Swap match"
        description={statusLine(data, me)}
        meta={<StatusChip status={data.status} />}
        actions={actions}
      />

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
          icon={LocationOnOutlinedIcon}
          tone="secondary"
          label="You are in"
          value={`Group ${me.fromGroup}`}
          hint={data.status === 'completed' ? 'Your old group' : 'Your group now'}
        />
        <StatCard
          icon={EastOutlinedIcon}
          tone="primary"
          label={data.status === 'completed' ? 'You moved to' : 'You would move to'}
          value={`Group ${me.toGroup}`}
          hint={`Choice ${me.rank} on your list`}
        />
        <StatCard icon={TimerOutlinedIcon} {...timeTile} />
        <StatCard
          icon={SwapHorizOutlinedIcon}
          tone="info"
          label="Swap type"
          value={typeLabel(data.type)}
          hint={`${TYPE_HINT[data.type] ?? ''} · ${data.confirmedCount} of ${data.membersCount} confirmed`}
        />
      </Box>

      {pending && (
        <SectionCard
          icon={CalendarViewWeekOutlinedIcon}
          title={
            shown
              ? week === 'next'
                ? `Your week in ${groupLabel(groups.next, groups.current)}`
                : `Your week now, group ${groups.current.groupNumber}`
              : 'Your week'
          }
          description={
            shown
              ? `${weekHint(shown.sessions)} · every lecture, tutorial and lab moves with the group`
              : undefined
          }
          actions={
            groups && (
              <ToggleButtonGroup
                size="small"
                exclusive
                value={week}
                onChange={(_, value) => value && setWeek(value)}
                aria-label="Which week to show"
              >
                <ToggleButton value="next">{`After: group ${groups.next.groupNumber}`}</ToggleButton>
                <ToggleButton value="current">{`Now: group ${groups.current.groupNumber}`}</ToggleButton>
              </ToggleButtonGroup>
            )
          }
        >
          {shown ? (
            <WeeklySchedule sessions={toScheduleSessions(shown.sessions)} />
          ) : (
            <Typography color="text.secondary">
              The timetables could not be loaded. Open My schedule to see your current week.
            </Typography>
          )}
        </SectionCard>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={`Move to group ${me.toGroup}?`}
        description={`When every student in the match confirms, your whole schedule moves from group ${me.fromGroup} to group ${me.toGroup}. This cannot be undone from the marketplace.`}
        confirmLabel="Confirm swap"
        loading={confirming}
        onClose={() => setConfirmOpen(false)}
        onConfirm={confirm}
      />

      <FormDialog
        open={declineOpen}
        title="Decline this match?"
        submitLabel="Decline match"
        loading={declining}
        onClose={() => setDeclineOpen(false)}
        onSubmit={decline}
      >
        <Typography color="text.secondary">
          The match is cancelled for every student in it, and nobody moves. The others go back to
          searching.
        </Typography>
        <RadioGroup
          value={keepSearching}
          onChange={(e) => setKeepSearching(e.target.value)}
          aria-label="After declining"
        >
          <FormControlLabel
            value="yes"
            control={<Radio />}
            label="Keep me in the marketplace and keep searching"
          />
          <FormControlLabel value="no" control={<Radio />} label="Leave the marketplace" />
        </RadioGroup>
      </FormDialog>
    </PageContainer>
  );
}
