import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import { Avatar, Box, Button, Chip, Skeleton, Stack, Typography } from '@mui/material';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined';
import MailOutlineIcon from '@mui/icons-material/EmailOutlined';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import http from '../../api/http';
import { getUnreadCount } from '../../api/notifications';
import { getMyPreferences } from '../../api/preferences';
import { getMyCourses, getMySchedule } from '../../api/schedules';
import { getMyWallet } from '../../api/wallets';
import { EmptyState, SectionCard, StatusChip, WorkflowStepper } from '../../ui';
import { palette } from '../../ui/themeVars';
import { SLOT_TYPE_LABELS, TIME_SLOTS } from '../../utils/scheduleConstants';
import { LatestNotifications, ListRow, TileRow } from './HomeParts';
import useHomeData from './useHomeData';

const loadSchedule = () => getMySchedule();
const loadCourses = () => getMyCourses();
const loadUnread = () => getUnreadCount();
const loadWallet = () => getMyWallet();
const loadPreferences = () => getMyPreferences();
const loadAdvisor = () => http.get('/advisors/my-advisor').then((res) => res.data.advisor ?? null);

const egp = (amount) => `EGP ${Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
const nowHHmm = () => dayjs().format('HH:mm');

// Today's classes as a timeline: every GUC slot, with what is in it, what is happening now and what is next.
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
      <SectionCard title={title} actions={action} flush>
        <Skeleton variant="rounded" height={240} />
      </SectionCard>
    );
  }
  if (!data) {
    return (
      <SectionCard title={title} actions={action} flush>
        <EmptyState
          title={status === 404 ? 'No schedule yet' : 'Your schedule could not be loaded'}
          description={
            status === 404
              ? 'Your weekly classes appear here as soon as your schedule is shared with you.'
              : 'Open My schedule to try again.'
          }
        />
      </SectionCard>
    );
  }
  const day = data.days?.find((d) => d.day === todayName);
  if (!day || day.isDayOff || day.sessions.length === 0) {
    const next = data.days?.find((d) => !d.isDayOff && d.sessions.length > 0);
    return (
      <SectionCard title={title} actions={action} flush>
        <EmptyState
          title={todayName === 'Friday' ? 'It is the weekend' : 'No classes today'}
          description={next ? `Your week starts on ${next.day} with ${next.sessions[0].courseCode} at ${next.sessions[0].startTime}.` : 'Enjoy the day off.'}
        />
      </SectionCard>
    );
  }
  const now = nowHHmm();
  const base = TIME_SLOTS.map((slot) => {
    const sessions = day.sessions.filter((s) => s.startTime < slot.end && slot.start < s.endTime);
    const state = now >= slot.end ? 'past' : now >= slot.start ? 'now' : 'later';
    return { slot, sessions, state };
  });
  const nextIndex = base.findIndex((r) => r.sessions.length && r.state === 'later');
  const rows = base.map((r, i) => ({
    ...r,
    tag: r.sessions.length && r.state === 'now' ? 'Now' : i === nextIndex ? 'Next' : null,
  }));
  return (
    <SectionCard title={title} actions={action} flush>
      {rows.map(({ slot, sessions, state, tag }) => (
        <ListRow
          key={slot.label}
          lead={`${slot.start}–${slot.end}`}
          title={sessions.length ? sessions.map((s) => `${s.courseCode}${s.courseName ? ` · ${s.courseName}` : ''}`).join(' / ') : 'Free slot'}
          detail={
            sessions.length
              ? sessions
                  .map((s) => `${SLOT_TYPE_LABELS[s.type] ?? s.type} ${s.groupNumber} · ${s.room}${s.week ? ` · week ${s.week}` : ''}`)
                  .join(' / ')
              : `${slot.label} slot`
          }
          highlight={tag === 'Now'}
          dim={state === 'past' || sessions.length === 0}
          trail={tag && <Chip size="small" color={tag === 'Now' ? 'secondary' : 'default'} variant={tag === 'Now' ? 'filled' : 'outlined'} label={tag} />}
        />
      ))}
    </SectionCard>
  );
}

const ADVISING_STEPS = ['Preferences submitted', 'Advisor builds your draft', 'Ready for your review', 'Processed'];

function AdvisingProgress({ preferences, schedule }) {
  if (preferences.loading || schedule.loading) return <Skeleton variant="rounded" height={88} />;
  const submitted = preferences.data?.submitted;
  const status = schedule.data?.status;
  const active = status === 'processed' ? 4 : status === 'ready_for_review' ? 2 : submitted ? 1 : 0;
  const deadline = preferences.data?.term?.advisingDeadline ? dayjs(preferences.data.term.advisingDeadline) : null;
  const daysLeft = deadline ? deadline.diff(dayjs(), 'day') : null;
  return (
    <SectionCard
      title="Advising progress"
      actions={
        deadline && (
          <Chip
            size="small"
            color={daysLeft !== null && daysLeft < 0 ? 'default' : 'secondary'}
            label={
              daysLeft < 0
                ? `Advising closed ${deadline.format('D MMM')}`
                : `Advising closes ${deadline.format('D MMM, HH:mm')} · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left`
            }
          />
        )
      }
    >
      <WorkflowStepper steps={ADVISING_STEPS} activeStep={active} />
    </SectionCard>
  );
}

function AdvisorSection() {
  const { loading, data, error } = useHomeData(loadAdvisor);
  return (
    <SectionCard title="Your advisor">
      {loading && <Skeleton variant="rounded" height={56} />}
      {error && <Typography color="text.secondary">Your advisor could not be loaded.</Typography>}
      {!loading && !error && !data && (
        <Typography color="text.secondary">No advisor is assigned to you yet. Your coordinator assigns one.</Typography>
      )}
      {data && (
        <Stack direction="row" spacing={1.75} sx={{ alignItems: 'center' }}>
          <Avatar sx={(t) => ({ width: 44, height: 44, bgcolor: palette(t).thread?.soft, color: palette(t).thread?.ink, fontWeight: 700, fontSize: 15 })}>
            {data.fullName?.split(/\s+/).slice(0, 2).map((p) => p[0]).join('')}
          </Avatar>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontWeight: 600 }} noWrap>
              {data.fullName}
            </Typography>
            <Typography noWrap sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 12.5, color: 'text.secondary' })}>
              {data.email}
            </Typography>
          </Box>
          <Button variant="outlined" size="small" startIcon={<MailOutlineIcon />} href={`mailto:${data.email}`}>
            Email
          </Button>
        </Stack>
      )}
    </SectionCard>
  );
}

// Home for normal and advising students: today's classes first, then the numbers, then advising and messages.
export default function StudentHome({ advising }) {
  const schedule = useHomeData(loadSchedule);
  const courses = useHomeData(loadCourses);
  const unread = useHomeData(loadUnread);
  const wallet = useHomeData(advising ? loadWallet : () => Promise.resolve(null));
  const preferences = useHomeData(advising ? loadPreferences : () => Promise.resolve(null));

  const tiles = [
    {
      label: 'Registered credit hours',
      value: courses.data?.totalCreditHours ?? 0,
      hint: courses.data ? `${courses.data.courses?.length ?? 0} courses` : 'No courses yet',
      icon: LibraryBooksOutlinedIcon,
      tone: 'info',
      to: '/my-schedule',
      loading: courses.loading,
      failed: !!courses.error && courses.status !== 404,
    },
    advising
      ? {
          label: 'Wallet balance',
          value: egp(wallet.data?.balance),
          hint: wallet.data?.transactions?.length ? `Last change ${dayjs(wallet.data.transactions[0].createdAt).format('D MMM')}` : 'No transactions yet',
          icon: AccountBalanceWalletOutlinedIcon,
          tone: 'success',
          to: '/wallet',
          loading: wallet.loading,
          failed: !!wallet.error,
        }
      : {
          label: 'Group',
          value: schedule.data?.groupNumber ? `Group ${schedule.data.groupNumber}` : 'Not assigned',
          hint: schedule.data?.term ? `${schedule.data.term.season} ${schedule.data.term.academicYear}` : 'Assigned by your coordinator',
          icon: GroupsOutlinedIcon,
          tone: 'info',
          to: '/swap-destinations',
          loading: schedule.loading,
        },
    {
      label: 'Schedule',
      value: schedule.data ? (schedule.data.status === 'processed' ? 'Final' : 'In review') : 'Not shared yet',
      hint: schedule.data?.term ? `${schedule.data.term.season} ${schedule.data.term.academicYear}` : 'Appears once shared',
      icon: SchoolOutlinedIcon,
      tone: 'primary',
      to: '/my-schedule',
      loading: schedule.loading,
    },
    {
      label: 'Notifications',
      value: `${unread.data ?? 0} unread`,
      hint: 'Requests, schedules, advising',
      icon: NotificationsNoneIcon,
      tone: 'secondary',
      to: '/notifications',
      loading: unread.loading,
      failed: !!unread.error,
    },
  ];

  return (
    <>
      {advising && <AdvisingProgress preferences={preferences} schedule={schedule} />}
      <TileRow tiles={tiles} />
      <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.45fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        <TodaySection schedule={schedule} />
        <Stack spacing={4}>
          {advising && <AdvisorSection />}
          {!advising && schedule.data && (
            <SectionCard title="This term">
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
                <StatusChip status={schedule.data.status} label={schedule.data.status === 'processed' ? 'Processed' : undefined} />
                <Typography variant="body2" color="text.secondary">
                  Days off: {schedule.data.daysOff?.length ? schedule.data.daysOff.join(', ') : 'none'}
                </Typography>
              </Stack>
            </SectionCard>
          )}
          <LatestNotifications />
        </Stack>
      </Box>
    </>
  );
}
