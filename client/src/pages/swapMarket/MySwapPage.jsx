import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import { getErrorMessage } from '../../api/http';
import { getMySwapEntry, withdrawMySwapEntry } from '../../api/swapMarket';
import {
  ConfirmDialog,
  DetailsList,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  WorkflowStepper,
  useNotify,
} from '../../ui';
import useLoad from '../dashboard/useLoad';
import {
  ENTRY_STEPS,
  choiceText,
  entryChip,
  entryStep,
  eventLabel,
  isActiveEntry,
  students,
  termLabel,
  timeLeft,
  typeLabel,
  when,
} from './studentSwapOptions';
import { isPast } from './swapMarketOptions';

// "1 student wants your group and 3 students are in groups you want. ..." (counts only, nobody named).
function demandText(demand) {
  const want = demand?.wantMyGroup ?? 0;
  const inGroups = demand?.inGroupsIWant ?? 0;
  return `${students(want)} ${want === 1 ? 'wants' : 'want'} your group and ${students(inGroups)} in the marketplace ${
    inGroups === 1 ? 'is' : 'are'
  } in groups you want. We check again every time someone joins and every 15 minutes.`;
}

// Events whose label already says what the note says ("Confirmed automatically", "Declined ... and kept searching").
const NOTE_IN_LABEL = new Set(['confirmed', 'declined']);

// What the student should do now, under the status.
function StatusAlert({ entry }) {
  const match = entry.currentMatch;
  const openMatch = match ? (
    <Button component={RouterLink} to={`/swap-market/matches/${match._id}`} size="small">
      Open match
    </Button>
  ) : null;
  switch (entry.displayStatus) {
    case 'searching':
      return (
        <InlineAlert severity="info" title="We are searching for a match">
          {demandText(entry.demand)}
        </InlineAlert>
      );
    case 'match_found':
      return (
        <InlineAlert severity="warning" title="A match was found" action={openMatch}>
          {`A spot in group ${match.toGroup} (${choiceText(match.rank)}) is available through a ${typeLabel(
            match.type,
          ).toLowerCase()}. Confirm by ${when(match.expiresAt)} (${timeLeft(match.expiresAt)}).`}
        </InlineAlert>
      );
    case 'waiting_for_others':
      return (
        <InlineAlert severity="info" title="Waiting for the other students" action={openMatch}>
          {`You confirmed your move to group ${match.toGroup}. ${match.confirmedCount} of ${match.membersCount} students confirmed; the match ends ${when(
            match.expiresAt,
          )} if someone does not answer.`}
        </InlineAlert>
      );
    case 'completed':
      return (
        <InlineAlert
          severity="success"
          title="Your swap is complete"
          action={
            <Button component={RouterLink} to="/my-schedule" size="small">
              Open my schedule
            </Button>
          }
        >
          Your whole schedule moved to your new group. Join again if you want another group.
        </InlineAlert>
      );
    case 'expired':
      return (
        <InlineAlert severity="warning" title="Your entry expired">
          The swap deadline passed before a swap was completed.
        </InlineAlert>
      );
    case 'cancelled':
      return (
        <InlineAlert severity="warning" title="Your entry was closed">
          {entry.history.at(-1)?.note || 'The system closed your entry.'} You can join again before
          the swap deadline.
        </InlineAlert>
      );
    default:
      return (
        <InlineAlert severity="info" title="You left the marketplace">
          You can join again before the swap deadline.
        </InlineAlert>
      );
  }
}

// Sprint 3, Smart Swap Marketplace, SM-07 (and SM-02 withdraw). The student always sees where their swap stands:
// the status (Searching, Match found, Waiting for others, Completed, Cancelled, Expired, Withdrawn), their ranked
// groups, how many students want their group or are in groups they want (counts only), and every event so far.
export default function MySwapPage() {
  const notify = useNotify();
  const entry = useLoad(() => getMySwapEntry(), 'my-swap-entry');
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  if (entry.loading) {
    return <LoadingState header={{ meta: 1, actions: 2 }} sections={['details', 'list', 'list']} />;
  }

  const data = entry.data;
  const active = isActiveEntry(data);
  const deadlinePassed = isPast(data?.term?.swapDeadline);
  const onHold = data?.status === 'on_hold';

  const withdraw = async () => {
    setWithdrawing(true);
    try {
      await withdrawMySwapEntry();
      notify.success(
        onHold
          ? 'You left the swap marketplace. The match was cancelled for everyone'
          : 'You left the swap marketplace',
      );
      setWithdrawOpen(false);
      entry.reload();
    } catch (error) {
      notify.error(getErrorMessage(error));
      setWithdrawOpen(false);
      entry.reload();
    } finally {
      setWithdrawing(false);
    }
  };

  let actions = null;
  if (active) {
    actions = (
      <>
        {data.status === 'searching' && !deadlinePassed && (
          <Button component={RouterLink} to="/swap-market/join" variant="outlined">
            Edit my groups
          </Button>
        )}
        <Button color="error" variant="outlined" onClick={() => setWithdrawOpen(true)}>
          Leave marketplace
        </Button>
      </>
    );
  } else if (!entry.error) {
    actions = (
      <Button component={RouterLink} to="/swap-market/join" variant="contained">
        Join the marketplace
      </Button>
    );
  }

  const chip = data ? entryChip(data.displayStatus) : null;
  const step = data ? entryStep(data.displayStatus) : null;
  return (
    <PageContainer>
      <PageHeader
        title="My swap"
        description="Where your swap marketplace entry stands, from searching to your new group."
        meta={chip ? <StatusChip status={chip.status} label={chip.label} /> : null}
        actions={actions}
      />

      {entry.error && (
        <ErrorState title="Could not load your swap" message={entry.error} onRetry={entry.reload} />
      )}

      {!entry.error && !data && (
        <EmptyState
          icon={StorefrontOutlinedIcon}
          title="You are not in the swap marketplace"
          description="Rank up to three groups you would move to. The system finds a direct swap or a three-student switch and asks you before anything changes."
        />
      )}

      {data && (
        <Stack spacing={3}>
          <SectionCard icon={InfoOutlinedIcon} title="Status">
            <Stack spacing={2.5}>
              <WorkflowStepper
                steps={ENTRY_STEPS}
                activeStep={step.activeStep}
                failed={step.failed}
              />
              <StatusAlert entry={data} />
              <DetailsList
                columns={3}
                items={[
                  {
                    label: 'Status',
                    value: <StatusChip status={chip.status} label={chip.label} />,
                  },
                  { label: 'Term', value: termLabel(data.term) },
                  { label: 'Group you leave', value: `Group ${data.fromGroup}` },
                  { label: 'Joined', value: when(data.createdAt) },
                  { label: 'Swap deadline', value: when(data.term?.swapDeadline) },
                  {
                    label: 'Current match',
                    value: data.currentMatch
                      ? `${typeLabel(data.currentMatch.type)} to group ${data.currentMatch.toGroup}`
                      : 'None',
                  },
                ]}
              />
            </Stack>
          </SectionCard>

          <SectionCard
            icon={FormatListNumberedIcon}
            title="Your ranked groups"
            description="1 is the group you want most."
          >
            <Stack spacing={1}>
              {data.preferences.map((p) => (
                <Stack
                  key={p.templateId}
                  direction="row"
                  spacing={1.5}
                  sx={{
                    alignItems: 'center',
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1,
                    px: 1.5,
                    py: 1,
                  }}
                >
                  <Chip size="small" color="primary" label={`#${p.rank}`} />
                  <Typography sx={{ fontWeight: 600, flex: 1 }}>Group {p.groupNumber}</Typography>
                  {p.autoAccept && (
                    <Chip size="small" variant="outlined" label="Switch without asking" />
                  )}
                </Stack>
              ))}
            </Stack>
          </SectionCard>

          <SectionCard
            icon={TimelineOutlinedIcon}
            title="Timeline"
            description="Every change to your entry, newest first."
          >
            <Stack component="ol" spacing={1.5} sx={{ m: 0, pl: 0, listStyle: 'none' }}>
              {[...data.history].reverse().map((event, index) => (
                <Box
                  component="li"
                  key={`${event.event}-${event.at}-${index}`}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', sm: '170px minmax(0, 1fr)' },
                    gap: 1,
                  }}
                >
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={(t) => ({ fontFamily: t.typography.fontFamilyMono })}
                  >
                    {when(event.at)}
                  </Typography>
                  <Box>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {eventLabel(event)}
                    </Typography>
                    {event.note && !NOTE_IN_LABEL.has(event.event) && (
                      <Typography variant="body2" color="text.secondary">
                        {event.note}
                      </Typography>
                    )}
                    {event.match && event.event === 'matched' && (
                      <Button
                        component={RouterLink}
                        to={`/swap-market/matches/${event.match}`}
                        size="small"
                        sx={{ px: 0, minWidth: 0 }}
                      >
                        View match
                      </Button>
                    )}
                  </Box>
                </Box>
              ))}
            </Stack>
          </SectionCard>
        </Stack>
      )}

      <ConfirmDialog
        open={withdrawOpen}
        title="Leave the swap marketplace?"
        description={
          onHold
            ? 'Your entry is closed and the match you are in is cancelled for every student in it. They go back to searching. You can join again before the swap deadline.'
            : 'Your entry is closed and we stop searching for you. You can join again before the swap deadline.'
        }
        confirmLabel="Leave marketplace"
        tone="error"
        loading={withdrawing}
        onClose={() => setWithdrawOpen(false)}
        onConfirm={withdraw}
      />
    </PageContainer>
  );
}
