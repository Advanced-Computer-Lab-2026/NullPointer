import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import { Box, Chip, Skeleton, Stack, Typography } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { getMyProfile } from '../../api/profile';
import { ROLE_LABELS } from '../../utils/constants';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import { SectionCard, StatCard, StatusChip } from '../../ui';
import { palette } from '../../ui/themeVars';
import useHomeData from './useHomeData';

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
};

// The top of the home page (UI revamp, second pass): one greeting line with the user's full name and role, then the
// rest of their profile as one compact row of facts. REQ-004 lives here (the My profile page was removed): every user
// sees their full name, GUC email and role; students also their student ID, student type, major, semester, academic
// standing, assigned advisor (advising students) and schedule status. /api/profile uses the login token (own profile).
const STUDENT_TYPE_LABELS = { advising: 'Advising student', normal: 'Normal student' };
const loadProfile = () => getMyProfile();

function Fact({ label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography
        component="dt"
        sx={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: 'text.secondary',
        }}
      >
        {label}
      </Typography>
      <Typography
        component="dd"
        sx={{ m: 0, mt: 0.25, fontSize: 13.5, fontWeight: 600, lineHeight: 1.6 }}
      >
        {children ?? '—'}
      </Typography>
    </Box>
  );
}

// `stats` (optional, staff homes): up to three StatCard tiles beside the greeting, the numbers the role checks first.
//   stats = [{ label, value, hint, icon, tone, to?, loading?, failed? }]   (`to` only when the tile opens a useful page)
export function AboutYou({ user, roleLabel, stats = [] }) {
  const { loading, data: profile, error } = useHomeData(loadProfile);
  const student = profile?.student;
  return (
    <Box
      sx={{
        display: 'grid',
        columnGap: 6,
        rowGap: 3,
        alignItems: 'center',
        gridTemplateColumns: '1fr',
        // Staff tiles fill the space the greeting leaves (the greeting takes only its own width) from 1000 px; below
        // that they move under it. Student homes have no tiles.
        ...(stats.length && {
          '@media (min-width: 1000px)': { gridTemplateColumns: 'auto minmax(0, 1fr)' },
        }),
      }}
    >
      <Box component="section" aria-label="About you" sx={{ minWidth: 0 }}>
        <Typography
          sx={(t) => ({
            fontFamily: t.typography.fontFamilyMono,
            fontSize: 12.5,
            color: 'text.secondary',
          })}
        >
          {dayjs().format('dddd D MMMM YYYY')} · {greeting()}
        </Typography>
        <Stack
          direction="row"
          useFlexGap
          spacing={1.5}
          sx={{ mt: 0.5, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}
        >
          <Typography variant="h4" component="h1">
            {profile?.fullName ?? user.fullName}
          </Typography>
          <Chip size="small" color="secondary" label={ROLE_LABELS[profile?.role] ?? roleLabel} />
        </Stack>
        {loading && (
          // The profile row: label over value, like the loaded row.
          <Stack
            direction="row"
            useFlexGap
            sx={{ mt: 1.5, flexWrap: 'wrap', columnGap: 3, rowGap: 1.5 }}
          >
            {[150, 70, 90, 50, 60, 130].slice(0, stats.length ? 1 : 6).map((width, i) => (
              <Box key={i}>
                <Skeleton variant="rounded" width={60} height={10} />
                <Skeleton variant="rounded" width={width} height={16} sx={{ mt: 0.75 }} />
              </Box>
            ))}
          </Stack>
        )}
        {error && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Your profile details could not be loaded. Reload the page to try again.
          </Typography>
        )}
        {profile && (
          <Box
            component="dl"
            sx={{
              m: 0,
              mt: 1.5,
              display: 'flex',
              flexWrap: 'wrap',
              columnGap: 4,
              rowGap: 1.25,
              alignItems: 'flex-start',
            }}
          >
            <Fact label="GUC email">
              <Box
                component="span"
                sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 12.5 })}
              >
                {profile.email}
              </Box>
            </Fact>
            {student && (
              <>
                <Fact label="Student ID">{student.studentId}</Fact>
                <Fact label="Student type">
                  {STUDENT_TYPE_LABELS[student.studentType] ?? student.studentType}
                </Fact>
                <Fact label="Major">{student.major}</Fact>
                <Fact label="Semester">{student.currentSemester}</Fact>
                <Fact label="Academic standing">
                  {student.academicStanding ? (
                    <StatusChip status={student.academicStanding} />
                  ) : null}
                </Fact>
                {student.studentType === 'advising' && (
                  <Fact label="Advisor">
                    {student.advisor ? student.advisor.fullName : 'Not assigned yet'}
                  </Fact>
                )}
                <Fact label="Schedule status">
                  {student.scheduleStatus ? <StatusChip status={student.scheduleStatus} /> : null}
                </Fact>
              </>
            )}
          </Box>
        )}
      </Box>
      {stats.length > 0 && <StatTiles tiles={stats} />}
    </Box>
  );
}

// The stat tiles beside the greeting: equal tiles that share the row's remaining width.
export function StatTiles({ tiles }) {
  return (
    <Box
      component="section"
      aria-label="At a glance"
      sx={{
        display: 'grid',
        gap: 1.5,
        gridTemplateColumns: { xs: '1fr', sm: `repeat(${tiles.length}, minmax(0, 1fr))` },
      }}
    >
      {tiles.map(({ loading, failed, ...tile }) =>
        loading ? (
          <Skeleton key={tile.label} variant="rounded" height={104} />
        ) : (
          <StatCard
            key={tile.label}
            {...tile}
            value={failed ? '—' : tile.value}
            hint={failed ? 'Could not load' : tile.hint}
          />
        ),
      )}
    </Box>
  );
}

// "Needs your attention" (UI revamp, second pass): the few things the user should act on now, each one sentence that
// opens the page where it is handled. Items with nothing to do are left out by the caller, so the list is short; an
// empty list says the user is all caught up.
//   items = [{ key, icon, title, detail?, to?, tone?: 'warning' | 'error' | 'info' | 'success', chip? }]
export function AttentionList({
  title = 'Needs your attention',
  items,
  loading = false,
  emptyText = 'You are all caught up.',
}) {
  return (
    <SectionCard icon={NotificationsActiveOutlinedIcon} title={title} flush>
      {loading &&
        // Attention rows: an icon and two lines each, like the loaded list.
        [0, 1, 2].map((i) => (
          <Stack
            key={i}
            direction="row"
            spacing={1.5}
            sx={{ alignItems: 'center', py: 1.25, borderBottom: 1, borderColor: 'divider' }}
          >
            <Skeleton variant="circular" width={20} height={20} />
            <Box sx={{ flex: 1 }}>
              <Skeleton variant="rounded" width="65%" height={14} />
              <Skeleton variant="rounded" width="45%" height={12} sx={{ mt: 0.75 }} />
            </Box>
          </Stack>
        ))}
      {!loading && items.length === 0 && (
        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', py: 2 }}>
          <CheckCircleOutlineIcon color="success" fontSize="small" />
          <Typography color="text.secondary">{emptyText}</Typography>
        </Stack>
      )}
      {!loading &&
        items.map(({ key, icon: Icon, title: text, detail, to, tone = 'warning', chip }) => (
          <ListRow
            key={key}
            to={to}
            icon={Icon && <Icon fontSize="small" sx={(t) => ({ color: palette(t)[tone]?.main })} />}
            title={text}
            detail={detail}
            trail={
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                {chip}
                {to && <ChevronRightIcon fontSize="small" sx={{ color: 'text.secondary' }} />}
              </Stack>
            }
          />
        ))}
    </SectionCard>
  );
}

// How long until a date, as a chip: "6 days left" (red under 48 hours) or "Closed".
export function CountdownChip({ date }) {
  if (!date) return null;
  const hours = dayjs(date).diff(dayjs(), 'hour');
  if (hours < 0) return <Chip size="small" variant="outlined" label="Closed" />;
  const days = Math.ceil(hours / 24);
  const label = hours < 24 ? `${hours} h left` : `${days} day${days === 1 ? '' : 's'} left`;
  return <Chip size="small" color={hours < 48 ? 'error' : 'secondary'} label={label} />;
}

// One row of a flat list on the page background: optional leading cell, title + detail, optional trailing cell.
export function ListRow({ lead, icon, title, detail, trail, highlight = false, dim = false, to }) {
  const content = (
    <Box
      sx={(t) => ({
        display: 'grid',
        gridTemplateColumns: `${lead ? '104px ' : ''}${icon ? '24px ' : ''}minmax(0, 1fr) auto`,
        alignItems: 'center',
        gap: 1.75,
        px: 1,
        py: 1.25,
        borderBottom: 1,
        borderColor: 'divider',
        borderRadius: highlight ? 1 : 0,
        bgcolor: highlight ? palette(t).thread?.soft : 'transparent',
        opacity: dim ? 0.6 : 1,
        color: 'text.primary',
        textDecoration: 'none',
        ...(to && { '&:hover': { bgcolor: 'action.hover' } }),
      })}
    >
      {lead && (
        <Typography
          sx={(t) => ({
            fontFamily: t.typography.fontFamilyMono,
            fontSize: 12.5,
            color: 'text.secondary',
          })}
        >
          {lead}
        </Typography>
      )}
      {icon && <Box sx={{ display: 'flex', alignItems: 'center' }}>{icon}</Box>}
      <Box sx={{ minWidth: 0 }}>
        <Typography noWrap={!icon} sx={{ fontSize: 14, fontWeight: 600 }}>
          {title}
        </Typography>
        {detail && (
          <Typography noWrap={!icon} variant="body2" color="text.secondary">
            {detail}
          </Typography>
        )}
      </Box>
      <Box>{trail}</Box>
    </Box>
  );
  return to ? (
    <Box component={RouterLink} to={to} sx={{ display: 'block', textDecoration: 'none' }}>
      {content}
    </Box>
  ) : (
    content
  );
}
