import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  AppBar,
  Box,
  Button,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Toolbar,
  Typography,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import NotificationBell from '../components/NotificationBell';
import useAuth from '../hooks/useAuth';
import navItems from './navItems';
import { ROLE_LABELS } from '../utils/constants';

const DRAWER_WIDTH = 240;

// The frame around every logged-in page: top bar, sidebar (built from navItems.js) and the page content.
export default function AppLayout() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const visibleItems = navItems.filter(
    // Show navigation only for the current user's permitted roles.
    (item) => !item.roles || item.roles.includes(user.role),
  );

  // Close mobile navigation after choosing a destination or dismissing the drawer.
  function closeNavigation() {
    setMobileOpen(false);
  }

  // Open navigation on narrow screens without reserving permanent sidebar space.
  function openNavigation() {
    setMobileOpen(true);
  }

  // Render identical role-filtered links in desktop and mobile navigation.
  function renderNavItem(item) {
    return (
      <ListItemButton key={item.path} component={NavLink} to={item.path} onClick={closeNavigation}>
        <ListItemText primary={item.label} />
      </ListItemButton>
    );
  }

  const navigation = (
    <Box component="nav" aria-label="Main navigation">
      <Toolbar />
      <List>
        <ListItemButton component={NavLink} to="/" end onClick={closeNavigation}>
          <ListItemText primary="Home" />
        </ListItemButton>
        {visibleItems.map(renderNavItem)}
      </List>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar
        position="fixed"
        sx={{
          // Keep the shared bar above both navigation drawer variants.
          zIndex: (theme) => theme.zIndex.drawer + 1,
        }}
      >
        <Toolbar>
          <IconButton
            color="inherit"
            aria-label="Open navigation"
            onClick={openNavigation}
            sx={{ display: { sm: 'none' }, mr: 1 }}
          >
            <MenuIcon />
          </IconButton>
          <Typography variant="h6" sx={{ flexGrow: 1, fontSize: { xs: '1rem', sm: '1.25rem' } }}>
            University Scheduling System
          </Typography>
          <NotificationBell />
          <Typography variant="body2" sx={{ mr: 2, display: { xs: 'none', md: 'block' } }}>
            {user.fullName} ({ROLE_LABELS[user.role]})
          </Typography>
          <Button color="inherit" onClick={logout} sx={{ flexShrink: 0 }}>
            Log out
          </Button>
        </Toolbar>
      </AppBar>
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', sm: 'block' },
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
        }}
      >
        {navigation}
      </Drawer>
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={closeNavigation}
        sx={{
          display: { xs: 'block', sm: 'none' },
          '& .MuiDrawer-paper': { width: DRAWER_WIDTH },
        }}
      >
        {navigation}
      </Drawer>
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, sm: 3 } }}>
        <Toolbar />
        <Outlet />
      </Box>
    </Box>
  );
}
