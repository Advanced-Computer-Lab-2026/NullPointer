import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import { Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { getNotifications } from '../../api/notifications';
import { EmptyState, SectionCard, StatCard } from '../../ui';
import { palette } from '../../ui/themeVars';
import useHomeData from './useHomeData';

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
};

// The top of the home page: today's date and role, a short greeting, and the role's main actions on the right.
export function HomeHeader({ user, roleLabel, actions }) {
  const firstName = user.fullName?.split(' ')[0] ?? '';
  return (
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-end' } }}>
      <Box>
        <Typography
          sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 12.5, color: 'text.secondary' })}
        >
          {dayjs().format('dddd D MMMM YYYY')} · {roleLabel}
        </Typography>
        <Typography variant="h4" component="h1" sx={{ mt: 0.75 }}>
          {greeting()}, {firstName}
        </Typography>
      </Box>
      {actions.length > 0 && (
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
          {actions.map(({ label, path, icon: Icon }, index) => (
            <Button
              key={path}
              component={RouterLink}
              to={path}
              variant={index === 0 ? 'contained' : 'outlined'}
              startIcon={Icon ? <Icon /> : undefined}
            >
              {label}
            </Button>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

// A row of stat tiles. tiles = [{ label, value, hint, icon, tone, to, loading, failed }]
export function TileRow({ tiles }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: `repeat(${tiles.length}, minmax(0, 1fr))` },
      }}
    >
      {tiles.map(({ loading, failed, ...tile }) =>
        loading ? (
          <Skeleton key={tile.label} variant="rounded" height={96} />
        ) : (
          <StatCard key={tile.label} {...tile} value={failed ? '—' : tile.value} hint={failed ? 'Could not load' : tile.hint} />
        ),
      )}
    </Box>
  );
}

// One row of a flat list on the page background: optional leading cell, title + detail, optional trailing cell.
export function ListRow({ lead, title, detail, trail, highlight = false, dim = false, to }) {
  const content = (
    <Box
      sx={(t) => ({
        display: 'grid',
        gridTemplateColumns: lead ? '104px minmax(0, 1fr) auto' : 'minmax(0, 1fr) auto',
        alignItems: 'center',
        gap: 1.75,
        px: 1.5,
        mx: -1.5,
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
        <Typography sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 12.5, color: 'text.secondary' })}>
          {lead}
        </Typography>
      )}
      <Box sx={{ minWidth: 0 }}>
        <Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>
          {title}
        </Typography>
        {detail && (
          <Typography noWrap variant="body2" color="text.secondary">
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

const loadLatest = () => getNotifications({ page: 1, limit: 4 });

// The latest notifications, with a link to all of them.
export function LatestNotifications() {
  const { loading, data, error } = useHomeData(loadLatest);
  return (
    <SectionCard
      title="Latest notifications"
      actions={
        <Button component={RouterLink} to="/notifications" size="small" endIcon={<ArrowForwardIcon />}>
          All notifications
        </Button>
      }
      flush
    >
      {loading && <Skeleton variant="rounded" height={150} />}
      {error && <Typography color="text.secondary" sx={{ py: 2 }}>Notifications could not be loaded.</Typography>}
      {data && data.items.length === 0 && (
        <EmptyState title="You are all caught up" description="New messages about your requests and schedules appear here." />
      )}
      {data?.items.map((n) => (
        <ListRow
          key={n._id}
          title={n.title}
          detail={n.message}
          to="/notifications"
          trail={
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              {!n.isRead && (
                <Box
                  aria-label="Unread"
                  sx={(t) => ({ width: 8, height: 8, borderRadius: '50%', bgcolor: palette(t).thread?.main })}
                />
              )}
              <Typography sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 12, color: 'text.secondary' })}>
                {dayjs(n.createdAt).format('D MMM')}
              </Typography>
            </Stack>
          }
        />
      ))}
    </SectionCard>
  );
}

// Every page this role can open, grouped like the sidebar: a compact "go to" index at the bottom of the home page.
export function QuickLinks({ groups }) {
  return (
    <SectionCard title="Go to" description="Every page you can open, grouped like the sidebar.">
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' } }}>
        {groups.map(({ group, items }) => (
          <Box key={group}>
            <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10.5 }}>
              {group}
            </Typography>
            <Stack sx={{ mt: 0.5 }}>
              {items.map(({ label, path, icon: Icon }) => (
                <Button
                  key={path}
                  component={RouterLink}
                  to={path}
                  color="inherit"
                  startIcon={Icon ? <Icon fontSize="small" /> : undefined}
                  sx={{ justifyContent: 'flex-start', fontWeight: 500, px: 1, mx: -1, '& .MuiButton-startIcon': { color: 'text.secondary' } }}
                >
                  {label}
                </Button>
              ))}
            </Stack>
          </Box>
        ))}
      </Box>
    </SectionCard>
  );
}
