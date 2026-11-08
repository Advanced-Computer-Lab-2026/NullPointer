import { Link as RouterLink } from 'react-router-dom';
import { Box, Card, CardActionArea, Chip, Stack, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AdvisorInfo from '../components/AdvisorInfo';
import useAuth from '../hooks/useAuth';
import { areaHomeWidgets } from '../areas';
import navItems, { NAV_GROUPS } from '../layouts/navItems';
import { PageContainer, SectionCard } from '../ui';
import { palette } from '../ui/themeVars';
import { ROLES, ROLE_LABELS } from '../utils/constants';

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
};

// The landing page after login: a welcome banner, the widgets each area registers for this role, and quick links
// to every page this role may open (the same links as the sidebar, grouped the same way).
export default function HomePage() {
  const { user } = useAuth();
  const items = navItems.filter(
    (item) => item.group !== 'Account' && (!item.roles || item.roles.includes(user.role)),
  );
  const widgets = areaHomeWidgets.filter(
    (widget) => !widget.roles || widget.roles.includes(user.role),
  );
  const firstName = user.fullName?.split(' ')[0] ?? '';

  return (
    <PageContainer>
      <Box
        sx={{
          p: { xs: 3, md: 4 },
          borderRadius: 4,
          color: 'primary.contrastText',
          background: (t) =>
            `linear-gradient(135deg, ${palette(t).primary.dark}, ${palette(t).primary.main})`,
        }}
      >
        <Typography variant="overline" sx={{ opacity: 0.85 }}>
          {greeting()}, {firstName}
        </Typography>
        <Typography variant="h4" component="h1" sx={{ color: 'inherit' }}>
          Welcome, {user.fullName}
        </Typography>
        <Stack
          direction="row"
          spacing={1}
          sx={{ mt: 1.5, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}
        >
          <Chip
            size="small"
            label={ROLE_LABELS[user.role] ?? user.role}
            sx={{ bgcolor: 'rgba(255,255,255,0.18)', color: 'inherit', fontWeight: 700 }}
          />
          <Typography sx={{ opacity: 0.9 }}>
            Everything you can do in the scheduling system, in one place.
          </Typography>
        </Stack>
      </Box>

      {user.role === ROLES.ADVISING_STUDENT && <AdvisorInfo />}

      {widgets.map(({ key, component: Widget }) => (
        <Widget key={key} />
      ))}

      {NAV_GROUPS.filter((group) => group !== 'Account').map((group) => {
        const groupItems = items.filter((item) => item.group === group);
        if (groupItems.length === 0) return null;
        return (
          <SectionCard key={group} title={group}>
            <Box
              sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
              }}
            >
              {groupItems.map(({ label, path, icon: Icon }) => (
                <Card key={path}>
                  <CardActionArea component={RouterLink} to={path} sx={{ p: 2 }}>
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                      {Icon && <Icon color="primary" />}
                      <Typography sx={{ fontWeight: 600, flexGrow: 1 }}>{label}</Typography>
                      <ArrowForwardIcon fontSize="small" color="disabled" />
                    </Stack>
                  </CardActionArea>
                </Card>
              ))}
            </Box>
          </SectionCard>
        );
      })}
    </PageContainer>
  );
}
