import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Box,
  Breadcrumbs,
  Button,
  Drawer,
  IconButton,
  Link,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Toolbar,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import MenuIcon from '@mui/icons-material/Menu';
import SearchIcon from '@mui/icons-material/Search';
import NotificationBell from '../components/NotificationBell';
import useAuth from '../hooks/useAuth';
import ColorModeToggle from './ColorModeToggle';
import CommandPalette from './CommandPalette';
import UserMenu from './UserMenu';
import navItems, { NAV_GROUPS } from './navItems';
import { palette } from '../ui/themeVars';
import { backTarget, buildTrail } from './trail';

const DRAWER_WIDTH = 256;

// The frame around every logged-in page: dark sidebar (grouped links, built from navItems.js and the area files),
// top bar (search, notifications, light/dark, account menu), breadcrumbs with an on-screen Back button, then the page.
export default function AppLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Only the links this role may see.
  const visibleItems = useMemo(
    () => navItems.filter((item) => !item.roles || item.roles.includes(user.role)),
    [user.role],
  );
  const sections = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        group,
        items: visibleItems.filter((item) => item.group === group),
      })).filter((section) => section.items.length > 0),
    [visibleItems],
  );
  const ungrouped = visibleItems.filter((item) => !NAV_GROUPS.includes(item.group));

  const trail = useMemo(
    () => buildTrail(location.pathname, visibleItems),
    [location.pathname, visibleItems],
  );
  const back = backTarget(trail);

  // Ctrl+K / Cmd+K opens the page search.
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const closeNavigation = () => setMobileOpen(false);

  const linkSx = {
    mx: 1.5,
    my: 0.25,
    px: 1.5,
    py: 0.9,
    borderRadius: 2,
    color: (t) => palette(t).sidebar?.muted,
    '& .MuiListItemIcon-root': { color: 'inherit', minWidth: 38 },
    '&:hover': {
      bgcolor: (t) => palette(t).sidebar?.active,
      color: (t) => palette(t).sidebar?.contrastText,
    },
    '&.active': {
      bgcolor: (t) => palette(t).sidebar?.active,
      color: (t) => palette(t).sidebar?.contrastText,
      boxShadow: (t) => `inset 3px 0 0 ${palette(t).primary.light}`,
    },
  };

  const renderLink = (item, props = {}) => {
    const Icon = item.icon;
    return (
      <ListItemButton
        key={item.path}
        component={NavLink}
        to={item.path}
        onClick={closeNavigation}
        sx={linkSx}
        {...props}
      >
        <ListItemIcon>{Icon ? <Icon fontSize="small" /> : null}</ListItemIcon>
        <ListItemText
          primary={item.label}
          slotProps={{ primary: { fontSize: 14, fontWeight: 600 } }}
        />
      </ListItemButton>
    );
  };

  const navigation = (
    <Box
      component="nav"
      aria-label="Main navigation"
      sx={{
        height: '100%',
        overflowY: 'auto',
        bgcolor: (t) => palette(t).sidebar?.main,
        color: (t) => palette(t).sidebar?.contrastText,
      }}
    >
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', px: 3, py: 2.5 }}>
        <Box
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: 36,
            height: 36,
            borderRadius: 2.5,
            bgcolor: 'primary.main',
          }}
        >
          <EventAvailableIcon fontSize="small" sx={{ color: 'primary.contrastText' }} />
        </Box>
        <Box>
          <Typography sx={{ fontWeight: 800, lineHeight: 1.1 }}>USS</Typography>
          <Typography variant="caption" sx={{ color: (t) => palette(t).sidebar?.muted }}>
            University Scheduling
          </Typography>
        </Box>
      </Stack>
      <List disablePadding>
        {renderLink({ label: 'Home', path: '/', icon: HomeOutlinedIcon }, { end: true })}
        {sections.map(({ group, items }) => (
          <Box key={group} sx={{ mt: 1.5 }}>
            <Typography
              variant="overline"
              sx={{
                px: 3.5,
                display: 'block',
                color: (t) => palette(t).sidebar?.muted,
                opacity: 0.8,
              }}
            >
              {group}
            </Typography>
            {items.map((item) => renderLink(item))}
          </Box>
        ))}
        {ungrouped.length > 0 && (
          <Box sx={{ mt: 1.5 }}>{ungrouped.map((item) => renderLink(item))}</Box>
        )}
      </List>
    </Box>
  );

  const paperSx = { width: DRAWER_WIDTH, boxSizing: 'border-box', border: 0 };

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: 'block' },
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': paperSx,
        }}
      >
        {navigation}
      </Drawer>
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={closeNavigation}
        sx={{ display: { xs: 'block', md: 'none' }, '& .MuiDrawer-paper': paperSx }}
      >
        {navigation}
      </Drawer>

      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <AppBar
          position="sticky"
          color="inherit"
          elevation={0}
          sx={{
            bgcolor: 'background.paper',
            color: 'text.primary',
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <Toolbar sx={{ gap: 1 }}>
            <IconButton
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
              sx={{ display: { md: 'none' } }}
            >
              <MenuIcon />
            </IconButton>
            <Button
              onClick={() => setPaletteOpen(true)}
              startIcon={<SearchIcon />}
              aria-label="Search pages"
              sx={{
                color: 'text.secondary',
                bgcolor: 'action.hover',
                px: 2,
                minWidth: { sm: 280 },
                justifyContent: 'flex-start',
                fontWeight: 500,
              }}
            >
              <Box
                component="span"
                sx={{ display: { xs: 'none', sm: 'inline' }, flexGrow: 1, textAlign: 'left' }}
              >
                Search pages
              </Box>
              <Box
                component="kbd"
                sx={{
                  display: { xs: 'none', sm: 'inline' },
                  ml: 2,
                  px: 0.75,
                  borderRadius: 1,
                  border: 1,
                  borderColor: 'divider',
                  fontSize: 12,
                  fontFamily: 'inherit',
                }}
              >
                Ctrl K
              </Box>
            </Button>
            <Box sx={{ flexGrow: 1 }} />
            <Tooltip title="Notifications">
              <Box>
                <NotificationBell />
              </Box>
            </Tooltip>
            <ColorModeToggle />
            <UserMenu user={user} onLogout={logout} />
          </Toolbar>
        </AppBar>

        <Box component="main" sx={{ p: { xs: 2, sm: 3, lg: 4 } }}>
          {back && (
            <Stack
              direction="row"
              spacing={2}
              sx={{ alignItems: 'center', mb: 2.5, mx: 'auto', maxWidth: 1500 }}
            >
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<ArrowBackIcon />}
                onClick={() => navigate(back.to)}
                sx={{ flexShrink: 0, borderColor: 'divider' }}
              >
                Back
              </Button>
              <Breadcrumbs aria-label="Breadcrumb" sx={{ minWidth: 0 }}>
                {trail.map((crumb, position) =>
                  position === trail.length - 1 ? (
                    <Typography
                      key={crumb.to}
                      color="text.primary"
                      aria-current="page"
                      sx={{ fontWeight: 600 }}
                    >
                      {crumb.label}
                    </Typography>
                  ) : (
                    <Link
                      key={crumb.to}
                      component={RouterLink}
                      to={crumb.to}
                      underline="hover"
                      color="text.secondary"
                    >
                      {crumb.label}
                    </Link>
                  ),
                )}
              </Breadcrumbs>
            </Stack>
          )}
          <Outlet />
        </Box>
      </Box>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={visibleItems}
      />
    </Box>
  );
}
