import { useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Box,
  Button,
  Chip,
  FormControlLabel,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from '@mui/material';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import CalendarViewWeekOutlinedIcon from '@mui/icons-material/CalendarViewWeekOutlined';
import { getErrorMessage } from '../../api/http';
import { confirmSwapMatch, declineSwapMatch, getMySwapMatch } from '../../api/swapMarket';
import WeeklySchedule from '../../components/WeeklySchedule';
import { toScheduleSessions } from '../../utils/swapSessions';
import {
  ConfirmDialog,
  DetailsList,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import useLoad from '../dashboard/useLoad';
import { choiceText, groupLabel, timeLeft, typeLabel, when } from './studentSwapOptions';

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

// What the student's answer is, in words.
function myAnswer(me) {
  if (me.autoAccepted) return 'Confirmed automatically (switch without asking)';
  if (me.confirmed) return `Confirmed ${when(me.confirmedAt)}`;
  return 'Not answered yet';
}

// One timetable column: the group's title and its week.
function GroupWeek({ title, group }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="subtitle1" component="h3" sx={{ mb: 1 }}>
        {title}
      </Typography>
      <WeeklySchedule sessions={toScheduleSessions(group.sessions)} />
    </Box>
  );
}

// Sprint 3, Smart Swap Marketplace, SM-04: the student sees the match the system found for them: their current and
// new group side by side, which choice it was, whether it is a direct swap or a double switch, how many students
// confirmed and the time left, then confirms or declines. The other students stay anonymous (as in REQ-036).
// Declining cancels the match for everyone; the student chooses whether to keep searching.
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

  if (match.loading) {
    return <LoadingState header={{ meta: 2, actions: 2 }} sections={['details', 'timetable']} />;
  }
  if (match.error) {
    return (
      <PageContainer>
        <PageHeader title="Swap match" />
        <ErrorState title="Could not load this match" message={match.error} onRetry={match.reload} />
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

  const actions = pending ? (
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
  ) : null;

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title={`Group ${me.toGroup}, ${choiceText(me.rank)}`}
        description={
          pending
            ? `A spot in group ${me.toGroup} (${choiceText(me.rank)}) is available. Confirm by ${when(data.expiresAt)}.`
            : 'This match is closed.'
        }
        meta={
          <>
            <StatusChip status={data.status} />
            <Chip size="small" variant="outlined" label={typeLabel(data.type)} />
            {pending && (
              <Chip
                size="small"
                color="warning"
                label={timeLeft(data.expiresAt, now)}
                aria-label={`Time left: ${timeLeft(data.expiresAt, now)}`}
              />
            )}
          </>
        }
        actions={actions}
      />

      <Stack spacing={3}>
        {pending && me.confirmed && (
          <InlineAlert severity="info" title="Waiting for the other students">
            {`${data.confirmedCount} of ${data.membersCount} students confirmed. When everyone confirms, all of you move at once. If someone declines or time runs out, the match is cancelled and you go back to searching.`}
          </InlineAlert>
        )}
        {data.status === 'completed' && (
          <InlineAlert
            severity="success"
            title={`You are now in group ${me.toGroup}`}
            action={
              <Button component={RouterLink} to="/my-schedule" size="small">
                Open my schedule
              </Button>
            }
          >
            Everyone confirmed and your whole schedule moved on {when(data.completedAt)}.
          </InlineAlert>
        )}
        {(data.status === 'cancelled' || data.status === 'expired') && (
          <InlineAlert
            severity="warning"
            title={data.status === 'expired' ? 'This match expired' : 'This match was cancelled'}
            action={
              <Button component={RouterLink} to="/swap-market" size="small">
                Open my swap
              </Button>
            }
          >
            {`${data.cancelReason ? `${data.cancelReason} ` : ''}Nobody moved.`}
          </InlineAlert>
        )}

        <SectionCard
          icon={SwapHorizOutlinedIcon}
          title="The match"
          description="The other students stay anonymous."
        >
          <DetailsList
            columns={3}
            items={[
              { label: 'Your move', value: `Group ${me.fromGroup} → group ${me.toGroup}` },
              { label: 'In your list', value: `#${me.rank} choice` },
              {
                label: 'Type',
                value:
                  data.type === 'cycle3'
                    ? 'Double switch: three students move at once'
                    : 'Direct swap: you and one student exchange groups',
              },
              {
                label: 'Confirmed',
                value: `${data.confirmedCount} of ${data.membersCount} students`,
              },
              { label: 'Your answer', value: myAnswer(me) },
              {
                label: 'Confirm by',
                value: pending
                  ? `${when(data.expiresAt)} (${timeLeft(data.expiresAt, now)})`
                  : when(data.expiresAt),
              },
            ]}
          />
        </SectionCard>

        {pending && (
          <SectionCard
            icon={CalendarViewWeekOutlinedIcon}
            title="Your week now and after the swap"
            description="Every lecture, tutorial and lab moves with the group."
          >
            {data.groups ? (
              <Box
                sx={{
                  display: 'grid',
                  gap: 3,
                  gridTemplateColumns: { xs: '1fr', xl: 'repeat(2, minmax(0, 1fr))' },
                }}
              >
                <GroupWeek
                  title={`Now: group ${data.groups.current.groupNumber}`}
                  group={data.groups.current}
                />
                <GroupWeek
                  title={`After: ${groupLabel(data.groups.next)}`}
                  group={data.groups.next}
                />
              </Box>
            ) : (
              <Typography color="text.secondary">
                The timetables could not be loaded. Open My schedule to see your current week.
              </Typography>
            )}
          </SectionCard>
        )}
      </Stack>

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
