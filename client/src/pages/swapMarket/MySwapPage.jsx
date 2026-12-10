import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import FormatListNumberedOutlinedIcon from '@mui/icons-material/FormatListNumberedOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import { getErrorMessage } from '../../api/http';
import { getEligibleSwapGroups, getMySwapEntry, withdrawMySwapEntry } from '../../api/swapMarket';
import { getSwapTerms } from '../../api/swapDestinations';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  SectionGrid,
  StatusChip,
  WorkflowStepper,
  useNotify,
} from '../../ui';
import { palette } from '../../ui/themeVars';
import useLoad from '../dashboard/useLoad';
import {
  ENTRY_STEPS,
  entryChip,
  entryStep,
  eventLabel,
  isActiveEntry,
  termLabel,
  timeLeft,
  typeLabel,
  when,
} from './studentSwapOptions';
import { isPast } from './swapMarketOptions';

// Events whose label already says what the note says ("Confirmed automatically", "Declined ... and kept searching").
const NOTE_IN_LABEL = new Set(['confirmed', 'declined']);

// Where the swap stands, in one line under the title, and the header button for it (the match itself opens from its
// row in My choices).
function statusOf(entry) {
  const match = entry.currentMatch;
  switch (entry.displayStatus) {
    case 'searching':
      return {
        text: 'Searching for a match. We tell you as soon as a swap into one of your groups comes up.',
      };
    case 'match_found':
      return {
        text: `A place in group ${match.toGroup} is waiting for you (${typeLabel(match.type).toLowerCase()}). Answer within ${timeLeft(match.expiresAt).replace(' left', '')}.`,
      };
    case 'waiting_for_others':
      return {
        text: `You confirmed group ${match.toGroup}. ${match.confirmedCount} of ${match.membersCount} students confirmed so far.`,
      };
    case 'completed':
      return {
        text: match?.toGroup
          ? `You are now in group ${match.toGroup}. Your whole week moved with you.`
          : 'Your swap is complete. Your whole week moved with you.',
        action: { label: 'Open my schedule', to: '/my-schedule', variant: 'contained' },
      };
    case 'expired':
      return { text: 'Your entry expired: the swap deadline passed before a swap came up.' };
    case 'cancelled':
      return { text: entry.history.at(-1)?.note || 'The system closed your entry.' };
    default:
      return { text: 'You left the marketplace. You can join again before the swap deadline.' };
  }
}

// One row of the ranked list: the rank, the group and how it is handled when a swap comes up.
function ChoiceRow({ rank, title, caption, chip, muted = false }) {
  return (
    <Box
      component="li"
      sx={(t) => ({
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        px: 2,
        py: 1.5,
        borderRadius: 1,
        border: '1.5px dashed',
        borderColor: palette(t).seam ?? palette(t).divider,
        bgcolor: muted ? 'transparent' : 'background.paper',
      })}
    >
      <Box
        aria-hidden
        sx={(t) => ({
          width: 32,
          height: 32,
          flexShrink: 0,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          fontWeight: 700,
          fontSize: 14,
          bgcolor: muted ? 'action.hover' : (palette(t).thread?.soft ?? 'action.hover'),
          color: muted ? 'text.secondary' : (palette(t).thread?.ink ?? palette(t).secondary.main),
        })}
      >
        {rank}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
        <Typography variant="caption" color="text.secondary">
          {caption}
        </Typography>
      </Box>
      {chip}
    </Box>
  );
}

// The history, newest first, on a line with a dot per event; the newest dot is filled.
function Timeline({ history }) {
  const events = [...history].reverse();
  return (
    <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none' }} aria-label="History">
      {events.map((event, index) => {
        const latest = index === 0;
        const last = index === events.length - 1;
        return (
          <Box
            component="li"
            key={`${event.event}-${event.at}-${index}`}
            sx={{ display: 'grid', gridTemplateColumns: '20px minmax(0, 1fr)', columnGap: 1.5 }}
          >
            <Box sx={{ position: 'relative', display: 'flex', justifyContent: 'center' }}>
              {!last && (
                <Box
                  aria-hidden
                  sx={{
                    position: 'absolute',
                    top: 14,
                    bottom: 0,
                    width: '2px',
                    bgcolor: 'divider',
                  }}
                />
              )}
              <Box
                aria-hidden
                sx={(t) => ({
                  mt: '5px',
                  width: latest ? 12 : 9,
                  height: latest ? 12 : 9,
                  borderRadius: '50%',
                  zIndex: 1,
                  bgcolor: latest ? 'primary.main' : 'background.default',
                  border: `2px solid ${latest ? palette(t).primary.main : palette(t).divider}`,
                })}
              />
            </Box>
            <Box sx={{ pb: last ? 0 : 2 }}>
              <Typography variant="body2" sx={{ fontWeight: latest ? 700 : 500 }}>
                {eventLabel(event)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {when(event.at)}
                {event.note && !NOTE_IN_LABEL.has(event.event) ? ` · ${event.note}` : ''}
              </Typography>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

// Sprint 3, Smart Swap Marketplace, SM-07 (and SM-02 withdraw). Built like the other Wovn pages: the header says
// where the swap stands and holds the buttons, the stepper shows the flow, then the ranked groups next to the history.
export default function MySwapPage() {
  const notify = useNotify();
  const entry = useLoad(() => getMySwapEntry(), 'my-swap-entry');
  // The term (and its swap deadline) for a student who has not joined: their newest term with a schedule.
  const newestTerm = useLoad(
    async () => {
      const terms = await getSwapTerms();
      return terms.length ? (await getEligibleSwapGroups(terms[0]._id)).term : null;
    },
    'my-swap-term',
    { skip: entry.loading || Boolean(entry.data) },
  );
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  if (entry.loading) {
    return <LoadingState header={{ meta: 1, actions: 2 }} sections={['details', 'list']} />;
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
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setWithdrawOpen(false);
      setWithdrawing(false);
      entry.reload();
    }
  };

  const chip = data ? entryChip(data.displayStatus) : null;
  const term = data?.term?.swapDeadline ? data.term : newestTerm.data;
  const status = data ? statusOf(data) : null;
  const step = data ? entryStep(data.displayStatus) : null;
  const match = data?.currentMatch;
  const movedTo = data?.displayStatus === 'completed' ? match?.toGroup : null;

  const actions = data ? (
    <>
      {active && (
        <Button color="error" onClick={() => setWithdrawOpen(true)}>
          Leave marketplace
        </Button>
      )}
      {active && data.status === 'searching' && !deadlinePassed && (
        <Button component={RouterLink} to="/swap-market/join" variant="outlined">
          Edit my choices
        </Button>
      )}
      {!active && !deadlinePassed && (
        <Button
          component={RouterLink}
          to="/swap-market/join"
          variant={status.action ? 'outlined' : 'contained'}
        >
          Join again
        </Button>
      )}
      {status.action && (
        <Button component={RouterLink} to={status.action.to} variant={status.action.variant}>
          {status.action.label}
        </Button>
      )}
    </>
  ) : null;

  const choiceChip = (groupNumber) => {
    if (movedTo === groupNumber) return <Chip size="small" color="success" label="Moved here" />;
    if (match && onHold && match.toGroup === groupNumber) {
      const waiting = data.displayStatus === 'waiting_for_others';
      return (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
          <Chip
            size="small"
            color={waiting ? 'info' : 'warning'}
            label={waiting ? 'You confirmed' : 'Matched'}
          />
          <Button
            component={RouterLink}
            to={`/swap-market/matches/${match._id}`}
            size="small"
            variant={waiting ? 'outlined' : 'contained'}
          >
            Open match
          </Button>
        </Stack>
      );
    }
    return null;
  };

  return (
    <PageContainer>
      <PageHeader
        title="My swap"
        description={status?.text}
        meta={
          <>
            {chip && <StatusChip status={chip.status} label={chip.label} />}
            {term?.swapDeadline && (
              <Chip
                size="small"
                variant="outlined"
                color={isPast(term.swapDeadline) ? 'error' : 'default'}
                label={`${isPast(term.swapDeadline) ? 'Swap deadline passed' : 'Swap deadline'} ${when(term.swapDeadline)}`}
              />
            )}
          </>
        }
        actions={actions}
      />

      {entry.error && (
        <ErrorState title="Could not load your swap" message={entry.error} onRetry={entry.reload} />
      )}

      {!entry.error && !data && (
        <EmptyState
          icon={StorefrontOutlinedIcon}
          title="You are not in the swap marketplace"
          description="Pick up to three groups you would move to. We find a swap and ask you before anything changes."
          action={
            <Button component={RouterLink} to="/swap-market/join" variant="contained">
              Join the marketplace
            </Button>
          }
        />
      )}

      {data && (
        <>
          <WorkflowStepper steps={ENTRY_STEPS} activeStep={step.activeStep} failed={step.failed} />

          <SectionGrid>
            <SectionCard
              icon={FormatListNumberedOutlinedIcon}
              title="My choices"
              description={`${termLabel(data.term)} · first is the one you want most`}
            >
              <Stack component="ol" spacing={1} sx={{ m: 0, p: 0, listStyle: 'none' }}>
                <ChoiceRow
                  muted
                  rank={<LocationOnOutlinedIcon sx={{ fontSize: 18 }} />}
                  title={`Group ${data.fromGroup}`}
                  caption={movedTo ? 'Your old group' : 'Your group now'}
                />
                {data.preferences.map((p) => (
                  <ChoiceRow
                    key={p.templateId}
                    rank={p.rank}
                    title={`Group ${p.groupNumber}`}
                    caption={
                      p.autoAccept ? 'Auto switch: moves you without asking' : 'Asks you first'
                    }
                    chip={choiceChip(p.groupNumber)}
                  />
                ))}
              </Stack>
            </SectionCard>

            <SectionCard icon={HistoryOutlinedIcon} title="History">
              <Timeline history={data.history} />
            </SectionCard>
          </SectionGrid>
        </>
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
