import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, Outlet, useLocation } from 'react-router-dom';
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
  Toolbar,
  Typography,
} from '@mui/material';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import MenuIcon from '@mui/icons-material/Menu';
import SearchIcon from '@mui/icons-material/Search';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import NotificationBell from '../components/NotificationBell';
import AskWovnPage from '../pages/askWovn/AskWovnPage';
import useAuth from '../hooks/useAuth';
import ColorModeToggle from './ColorModeToggle';
import CommandPalette from './CommandPalette';
import UserMenu from './UserMenu';
import { NAV_GROUPS, groupTabs, itemsForRole, sidebarEntries, sidebarPages } from './navItems';
import BrandLockup from '../ui/BrandLockup';
import { palette } from '../ui/themeVars';
import { PageTabsContext } from '../ui/pageTabsContext';
import { activeNavPath, buildTrail, rememberSearch, withRememberedSearch } from './trail';

const DRAWER_WIDTH = 256;
const HOME = { label: 'Home', path: '/', icon: HomeOutlinedIcon };

// The frame around every logged-in page: the ink sidebar (Wovn lockup, grouped links built from navItems.js and the
// area files, one link per tab group), the top bar (page search, notifications, light/dark, account), and a breadcrumb
// for pages that are not themselves in the sidebar (the breadcrumb is the way back; there is no separate Back button).
// Then the page, with its tab group's tab strip when it is one of the tabs.
export default function AppLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [wovnOpen, setWovnOpen] = useState(false);

  useEffect(() => {
    if (location.state?.openWovn) setWovnOpen(true);
  }, [location.state]);

  // Every page this role may open (for the page search), and the ones that are sidebar pages (links and tabs).
  const visibleItems = useMemo(() => itemsForRole(user.role), [user.role]);
  const pageItems = useMemo(() => sidebarPages(visibleItems), [visibleItems]);
  const entries = useMemo(() => sidebarEntries(visibleItems), [visibleItems]);
  const sections = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        group,
        items: entries.filter((entry) => entry.group === group),
      })).filter((section) => section.items.length > 0),
    [entries],
  );
  // `top` links sit right under Home (Search by ID); other links without a known section go last.
  const topLinks = entries.filter((entry) => entry.top);
  const ungrouped = entries.filter((entry) => !entry.top && !NAV_GROUPS.includes(entry.group));

  // A page opened from another page may bring that page's trail in the navigation state (`trail`, `label`).
  const trail = useMemo(
    () => buildTrail(location.pathname, pageItems, location.state?.trail, location.state?.label),
    [location.pathname, location.state, pageItems],
  );
  // Remember each page's query string, so the breadcrumb and the tabs return to a list with its search and filters.
  useEffect(() => {
    rememberSearch(location.pathname, location.search);
  }, [location.pathname, location.search]);
  // Exactly one sidebar link is active: the page itself, a tab of its group, or the sidebar page it was opened from.
  const activePath = useMemo(
    () => activeNavPath(location.pathname, pageItems) ?? (location.pathname === '/' ? '/' : null),
    [location.pathname, pageItems],
  );
  const activeEntry = entries.find((entry) => entry.members.includes(activePath));
  // The tab strip shows on the tab pages themselves (not on a details page opened from one).
  const pageTabs = useMemo(() => {
    const current = pageItems.find((item) => item.path === location.pathname.replace(/\/+$/, ''));
    if (!current?.tabGroup) return null;
    const tabs = groupTabs(current.tabGroup, visibleItems);
    if (tabs.length < 2) return null;
    return {
      value: current.path,
      tabs: tabs.map((tab) => ({ ...tab, to: withRememberedSearch(tab.path) })),
    };
    // location.search is listed so a remembered query string is picked up after a filter change.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [pageItems, visibleItems, location.pathname, location.search]);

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

  const linkSx = (t) => {
    const p = palette(t);
    return {
      mx: 1.5,
      my: 0.25,
      px: 1.5,
      py: 0.8,
      borderRadius: 1,
      color: p.sidebar?.muted,
      '& .MuiListItemIcon-root': { color: 'inherit', minWidth: 36 },
      '&:hover': { bgcolor: p.sidebar?.active, color: p.sidebar?.contrastText },
      // The active link is a stitched patch: ink background, a dashed thread around it.
      '&.active': {
        bgcolor: p.sidebar?.active,
        color: p.sidebar?.contrastText,
        outline: `1.5px dashed ${p.sidebar?.thread}`,
        outlineOffset: '-4px',
      },
      '&.Mui-focusVisible': { outline: `2px solid ${p.sidebar?.thread}`, outlineOffset: '-2px' },
    };
  };

  const renderLink = (item) => {
    const Icon = item.icon;
    const active = item === HOME ? activePath === '/' : item === activeEntry;
    return (
      <ListItemButton
        key={item.path}
        component={RouterLink}
        to={item === HOME ? item.path : withRememberedSearch(item.path)}
        className={active ? 'active' : undefined}
        aria-current={active ? 'page' : undefined}
        onClick={closeNavigation}
        sx={linkSx}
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
        pb: 3,
        bgcolor: (t) => palette(t).sidebar?.main,
        color: (t) => palette(t).sidebar?.contrastText,
        // The sidebar is ink in both modes: its scrollbar thumb uses the sidebar's own shade instead of the seam.
        scrollbarColor: (t) => `${palette(t).sidebar?.active} transparent`,
        '&::-webkit-scrollbar-thumb': { backgroundColor: (t) => palette(t).sidebar?.active },
        '&::-webkit-scrollbar-thumb:hover': { backgroundColor: (t) => palette(t).sidebar?.muted },
      }}
    >
      <Box
        component={RouterLink}
        to="/"
        onClick={closeNavigation}
        aria-label="Wovn home"
        sx={{ display: 'block', px: 3, pt: 2.75, pb: 2.25, textDecoration: 'none' }}
      >
        <BrandLockup tone="dark" />
      </Box>
      <List disablePadding>
        {renderLink(HOME)}
        {topLinks.map((item) => renderLink(item))}
        {sections.map(({ group, items }) => (
          <Box key={group} sx={{ mt: 2.5 }}>
            <Typography
              component="h2"
              sx={(t) => ({
                mx: 3,
                mb: 0.75,
                pt: 1.5,
                px: 0.5,
                display: 'block',
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                lineHeight: 1.4,
                color: palette(t).sidebar?.contrastText,
                opacity: 0.72,
                borderTop: `1.5px dashed ${palette(t).sidebar?.active}`,
              })}
            >
              {group}
            </Typography>
            {items.map((item) => renderLink(item))}
          </Box>
        ))}
        {ungrouped.length > 0 && (
          <Box sx={{ mt: 2 }}>{ungrouped.map((item) => renderLink(item))}</Box>
        )}
      </List>
    </Box>
  );

  const paperSx = { width: DRAWER_WIDTH, boxSizing: 'border-box', border: 0 };

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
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

      <Box sx={{ flexGrow: 1, minWidth: 0, mr: wovnOpen ? { md: '400px' } : 0 }}>
        <AppBar
          position="sticky"
          color="inherit"
          elevation={0}
          sx={{
            bgcolor: 'background.default',
            color: 'text.primary',
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <Toolbar sx={{ gap: 1, minHeight: { xs: 60, sm: 64 }, px: { xs: 2, sm: 3, lg: 4 } }}>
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
              variant="outlined"
              color="inherit"
              sx={{
                color: 'text.secondary',
                bgcolor: 'background.paper',
                borderColor: 'divider',
                px: 1.5,
                minWidth: { sm: 320 },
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
                sx={(t) => ({
                  display: { xs: 'none', sm: 'inline' },
                  ml: 2,
                  px: 0.75,
                  borderRadius: 0.5,
                  border: 1,
                  borderColor: 'divider',
                  fontSize: 11,
                  fontFamily: t.typography.fontFamilyMono,
                })}
              >
                Ctrl K
              </Box>
            </Button>
            <Box sx={{ flexGrow: 1 }} />
            {/* The bell's tooltip lives in NotificationBell, so it hides while the panel is open. */}
            <NotificationBell />
            <ColorModeToggle />
            <UserMenu user={user} onLogout={logout} />
          </Toolbar>
        </AppBar>

        <Box component="main" sx={{ px: { xs: 2, sm: 3, lg: 4 }, pt: { xs: 2.5, md: 3.5 }, pb: 4 }}>
          {trail.length > 1 && (
            <Box sx={{ mb: 2.5, mx: 'auto', maxWidth: 1500 }}>
              <Breadcrumbs
                aria-label="Breadcrumb"
                separator={<NavigateNextIcon fontSize="small" />}
                sx={{ minWidth: 0, fontSize: 14 }}
              >
                {trail.map((crumb, position) =>
                  position === trail.length - 1 ? (
                    <Typography
                      key={crumb.to}
                      color="text.primary"
                      aria-current="page"
                      sx={{ fontWeight: 600, fontSize: 14 }}
                    >
                      {crumb.label}
                    </Typography>
                  ) : (
                    <Link
                      key={crumb.to}
                      component={RouterLink}
                      to={withRememberedSearch(crumb.to)}
                      underline="hover"
                      color="text.secondary"
                    >
                      {crumb.label}
                    </Link>
                  ),
                )}
              </Breadcrumbs>
            </Box>
          )}
          <PageTabsContext.Provider value={pageTabs}>
            <Outlet />
          </PageTabsContext.Provider>
        </Box>
      </Box>

      <AskWovnPage
        open={wovnOpen}
        onOpen={() => setWovnOpen(true)}
        onClose={() => setWovnOpen(false)}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={visibleItems}
      />
    </Box>
  );
}
