import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import { Avatar, Box, Button, Chip, Skeleton, Stack, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ChangeCircleOutlinedIcon from '@mui/icons-material/ChangeCircleOutlined';
import DraftsOutlinedIcon from '@mui/icons-material/DraftsOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import MailOutlineIcon from '@mui/icons-material/EmailOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import TuneIcon from '@mui/icons-material/Tune';
import http from '../../api/http';
import { listMyApprovedRequests } from '../../api/myExtraHours';
import { getMyPreferences } from '../../api/preferences';
import { getMySchedule } from '../../api/schedules';
import { listMySlotChangeRequests } from '../../api/slotChangeRequests';
import { getSwapTerms } from '../../api/swapDestinations';
import { getCurrentSwapRequest, listEligibleSwapRequests } from '../../api/swapRequests';
import { getMyWallet } from '../../api/wallets';
import { EmptyState, SectionCard, SectionGrid, WorkflowStepper } from '../../ui';
import { palette } from '../../ui/themeVars';
import { SLOT_TYPE_LABELS, TIME_SLOTS } from '../../utils/scheduleConstants';
import { AttentionList, CountdownChip, ListRow } from './HomeParts';
import useHomeData from './useHomeData';
import PersonPinOutlinedIcon from '@mui/icons-material/PersonPinOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';

// Home for normal and advising students (UI revamp, third pass):
//   header - the profile (no stat tiles: today's list and the attention list already say what matters)
//   left   - today's four slots, with what is on now and what is next
//   right  - what the student should act on now, each item opening the page where it is handled
// Advising students also see where their advising stands (one stepper) and how to reach their advisor.

const none = () => Promise.resolve(null);
const loadSchedule = () => getMySchedule();
const loadWallet = () => getMyWallet();
const loadPreferences = () => getMyPreferences();
const loadAdvisor = () => http.get('/advisors/my-advisor').then((res) => res.data.advisor ?? null);
// Pending slot-change requests (REQ-041), first page.
const loadSlotChanges = () =>
  listMySlotChangeRequests({ page: 1 }).then(
    (res) => (res?.items ?? []).filter((r) => r.status === 'pending').length,
  );
// Approved extra hours whose payment the student still has to choose (REQ-090).
const loadToSettle = () =>
  listMyApprovedRequests({ page: 1, limit: 20 }).then((res) =>
    (res?.items ?? []).filter((r) => r.settlement?.status === 'awaiting_payment_choice'),
  );
// The swap state of the latest term (REQ-035/036): the student's own open request and the requests they could take.
const loadSwap = async () => {
  const terms = await getSwapTerms();
  const term = terms?.[0];
  if (!term) return null;
  const [current, eligible] = await Promise.all([
    getCurrentSwapRequest(term._id),
    listEligibleSwapRequests({ term: term._id, page: 1 }),
  ]);
  return { term, current, eligibleCount: eligible?.meta?.total ?? eligible?.items?.length ?? 0 };
};

const egp = (amount) =>
  `EGP ${Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
const nowHHmm = () => dayjs().format('HH:mm');
const longDate = (value) => dayjs(value).format('D MMM, HH:mm');

// Today's classes as the day's four GUC slots.
function TodaySection({ schedule }) {
  const { loading, data, status } = schedule;
  const todayName = dayjs().format('dddd');
  const title = `Today, ${todayName}`;
  const action = (
    <Button component={RouterLink} to="/my-schedule" size="small" endIcon={<ArrowForwardIcon />}>
      Full week
    </Button>
  );
  if (loading) {
    return (
      <SectionCard icon={TodayOutlinedIcon} title={title} actions={action} flush>
        {/* The day's four slots: time on the left, two lines beside it, like the loaded rows. */}
        {TIME_SLOTS.map((slot) => (
          <Stack
            key={slot.label}
            direction="row"
            spacing={2}
            sx={{ alignItems: 'center', py: 1.25, borderBottom: 1, borderColor: 'divider' }}
          >
            <Skeleton variant="rounded" width={80} height={12} />
            <Box sx={{ flex: 1 }}>
              <Skeleton variant="rounded" width="55%" height={14} />
              <Skeleton variant="rounded" width="25%" height={12} sx={{ mt: 0.75 }} />
            </Box>
          </Stack>
        ))}
      </SectionCard>
    );
  }
  if (!data) {
    return (
      <SectionCard icon={TodayOutlinedIcon} title={title} flush>
        <EmptyState
          title={status === 404 ? 'No schedule yet' : 'Your schedule could not be loaded'}
          description={
            status === 404
              ? 'Your classes appear here as soon as your schedule is shared with you.'
              : 'Open My schedule to try again.'
          }
        />
      </SectionCard>
    );
  }
  const day = data.days?.find((d) => d.day === todayName);
  const sessions = [...(day?.sessions ?? [])].sort((a, b) =>
    a.startTime.localeCompare(b.startTime),
  );
  if (sessions.length === 0) {
    const next = data.days?.find((d) => !d.isDayOff && d.sessions.length > 0);
    const first =
      next && [...next.sessions].sort((a, b) => a.startTime.localeCompare(b.startTime))[0];
    return (
      <SectionCard icon={TodayOutlinedIcon} title={title} actions={action} flush>
        <EmptyState
          title={todayName === 'Friday' ? 'It is the weekend' : 'No classes today'}
          description={
            first
              ? `Your next class: ${first.courseCode} on ${next.day} at ${first.startTime}.`
              : 'Enjoy the day off.'
          }
        />
      </SectionCard>
    );
  }
  // Every GUC slot of the day, in order: what is in it, or a free slot. What is on now is highlighted, the next class
  // is tagged, and slots that are over are dimmed.
  const now = nowHHmm();
  const rows = TIME_SLOTS.map((slot) => {
    const inSlot = sessions.filter((s) => s.startTime < slot.end && slot.start < s.endTime);
    const state = now >= slot.end ? 'past' : now >= slot.start ? 'now' : 'later';
    return { slot, inSlot, state };
  });
  const nextIndex = rows.findIndex((row) => row.inSlot.length && row.state === 'later');
  return (
    <SectionCard icon={TodayOutlinedIcon} title={title} actions={action} flush>
      {rows.map(({ slot, inSlot, state }, i) => {
        const tag = inSlot.length && state === 'now' ? 'Now' : i === nextIndex ? 'Next' : null;
        return (
          <ListRow
            key={slot.label}
            lead={`${slot.start}–${slot.end}`}
            title={
              inSlot.length
                ? inSlot
                    .map((s) => `${s.courseCode}${s.courseName ? ` · ${s.courseName}` : ''}`)
                    .join(' / ')
                : 'Free slot'
            }
            detail={
              inSlot.length
                ? inSlot
                    .map(
                      (s) =>
                        `${SLOT_TYPE_LABELS[s.type] ?? s.type} ${s.groupNumber} · room ${s.room}${s.week ? ` · week ${s.week} only` : ''}`,
                    )
                    .join(' / ')
                : `${slot.label} slot`
            }
            highlight={tag === 'Now'}
            dim={state === 'past' || inSlot.length === 0}
            trail={
              tag && (
                <Chip
                  size="small"
                  color={tag === 'Now' ? 'secondary' : 'default'}
                  variant={tag === 'Now' ? 'filled' : 'outlined'}
                  label={tag}
                />
              )
            }
          />
        );
      })}
    </SectionCard>
  );
}

const ADVISING_STEPS = [
  'Preferences submitted',
  'Advisor builds your draft',
  'Ready for your review',
  'Processed',
];

// Where the advising student's schedule stands, with the advising deadline.
function AdvisingProgress({ preferences, schedule }) {
  if (preferences.loading || schedule.loading) return <Skeleton variant="rounded" height={72} />;
  const submitted = preferences.data?.submitted;
  const status = schedule.data?.status;
  const active = status === 'processed' ? 4 : status === 'ready_for_review' ? 2 : submitted ? 1 : 0;
  const deadline = preferences.data?.term?.advisingDeadline;
  return (
    <SectionCard icon={EventAvailableOutlinedIcon}
      title="Your advising"
      actions={
        deadline && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              Advising closes {longDate(deadline)}
            </Typography>
            <CountdownChip date={deadline} />
          </Stack>
        )
      }
    >
      <WorkflowStepper steps={ADVISING_STEPS} activeStep={active} />
    </SectionCard>
  );
}

function AdvisorSection() {
  const { loading, data, error } = useHomeData(loadAdvisor);
  if (error) return null;
  return (
    <SectionCard icon={PersonPinOutlinedIcon} title="Your advisor" flush>
      {loading && <Skeleton variant="rounded" height={56} sx={{ mt: 1 }} />}
      {!loading && !data && (
        <Typography color="text.secondary" sx={{ py: 2 }}>
          No advisor is assigned to you yet. Your coordinator assigns one.
        </Typography>
      )}
      {data && (
        <Stack direction="row" spacing={1.75} sx={{ alignItems: 'center', py: 1.5 }}>
          <Avatar
            sx={(t) => ({
              width: 40,
              height: 40,
              bgcolor: palette(t).thread?.soft,
              color: palette(t).thread?.ink,
              fontWeight: 700,
              fontSize: 14,
            })}
          >
            {data.fullName
              ?.split(/\s+/)
              .slice(0, 2)
              .map((p) => p[0])
              .join('')}
          </Avatar>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontWeight: 600 }} noWrap>
              {data.fullName}
            </Typography>
            <Typography
              noWrap
              sx={(t) => ({
                fontFamily: t.typography.fontFamilyMono,
                fontSize: 12.5,
                color: 'text.secondary',
              })}
            >
              {data.email}
            </Typography>
          </Box>
          <Button
            variant="outlined"
            size="small"
            startIcon={<MailOutlineIcon />}
            href={`mailto:${data.email}`}
          >
            Email
          </Button>
        </Stack>
      )}
    </SectionCard>
  );
}

// What a normal student can act on: their swap request (REQ-035/038) and the open requests they could take (REQ-036).
function normalStudentItems(swap) {
  const items = [];
  const current = swap.data?.current;
  const open = current?.request;
  const deadline = current?.term?.swapDeadline;
  if (open) {
    items.push({
      key: 'swap-open',
      icon: SwapHorizIcon,
      tone: 'info',
      title: `Your swap request to group ${open.desiredGroups?.join(', ')} is open`,
      detail: deadline
        ? `It stays open until ${longDate(deadline)} unless someone takes it`
        : undefined,
      to: '/swap-requests',
      chip: <CountdownChip date={deadline} />,
    });
  } else if (deadline && !current?.deadlinePassed) {
    items.push({
      key: 'swap-window',
      icon: SwapHorizIcon,
      tone: 'info',
      title: 'Want another group? You can still request a swap',
      detail: `Swaps close ${longDate(deadline)}`,
      to: '/swap-requests/new',
      chip: <CountdownChip date={deadline} />,
    });
  }
  if (swap.data?.eligibleCount > 0) {
    const n = swap.data.eligibleCount;
    items.push({
      key: 'swap-eligible',
      icon: DraftsOutlinedIcon,
      title: `${n} open swap request${n === 1 ? '' : 's'} you can take`,
      detail: 'Students in other groups want to move into yours',
      to: '/swap-requests/open',
    });
  }
  return items;
}

// What an advising student can act on: the next advising step, pending slot changes, extra hours to pay.
function advisingStudentItems({ preferences, schedule, slotChanges, toSettle, wallet }) {
  const items = [];
  const prefs = preferences.data;
  const status = schedule.data?.status;
  if (prefs?.isOpen && !prefs?.submitted) {
    items.push({
      key: 'preferences',
      icon: TuneIcon,
      title: 'Submit your scheduling preferences',
      detail: 'Your advisor uses them to build your draft',
      to: '/preferences',
      chip: <CountdownChip date={prefs.term?.advisingDeadline} />,
    });
  }
  if (status === 'ready_for_review') {
    items.push({
      key: 'review',
      icon: EventAvailableOutlinedIcon,
      title: 'Your schedule is ready for you to review',
      detail: 'Request a slot change before it is processed if something does not work',
      to: '/my-schedule',
    });
  }
  if (slotChanges.data > 0) {
    items.push({
      key: 'slot-changes',
      icon: ChangeCircleOutlinedIcon,
      tone: 'info',
      title: `${slotChanges.data} slot-change request${slotChanges.data === 1 ? '' : 's'} waiting for your advisor`,
      detail: 'You will get a notification when it is decided',
      to: '/slot-change-requests',
    });
  }
  for (const request of toSettle.data ?? []) {
    items.push({
      key: `settle-${request._id ?? request.id}`,
      icon: PaymentsOutlinedIcon,
      tone: 'error',
      title: `Choose how to pay for your extra hours (${egp(request.totalCost)})`,
      detail: wallet.data
        ? `Pay now or add it to your next installment. Wallet balance ${egp(wallet.data.balance)}`
        : 'Pay now or add it to your next installment',
      to: '/extra-hours-settlement',
    });
  }
  return items;
}

export default function StudentHome({ advising, header }) {
  const schedule = useHomeData(loadSchedule);
  const preferences = useHomeData(advising ? loadPreferences : none);
  const slotChanges = useHomeData(advising ? loadSlotChanges : none);
  const toSettle = useHomeData(advising ? loadToSettle : none);
  const wallet = useHomeData(advising ? loadWallet : none);
  const swap = useHomeData(advising ? none : loadSwap);

  const items = advising
    ? advisingStudentItems({ preferences, schedule, slotChanges, toSettle, wallet })
    : normalStudentItems(swap);
  const loading = advising
    ? preferences.loading || slotChanges.loading || toSettle.loading
    : swap.loading;

  return (
    <>
      {header([])}
      {advising && <AdvisingProgress preferences={preferences} schedule={schedule} />}
      <SectionGrid>
        <TodaySection schedule={schedule} />
        <Stack spacing={4}>
          <AttentionList items={items} loading={loading} />
          {advising && <AdvisorSection />}
        </Stack>
      </SectionGrid>
    </>
  );
}
