import { NavLink, Outlet } from 'react-router-dom';
import { AppBar, Box, Button, Drawer, List, ListItemButton, ListItemText, Toolbar, Typography } from '@mui/material';
import NotificationBell from '../components/NotificationBell';
import useAuth from '../hooks/useAuth';
import navItems from './navItems';
import { ROLE_LABELS } from '../utils/constants';

const DRAWER_WIDTH = 240;

// The frame around every logged-in page: top bar, sidebar (built from navItems.js) and the page content.
export default function AppLayout() {
  const { user, logout } = useAuth();
  const visibleItems = navItems.filter((item) => !item.roles || item.roles.includes(user.role));

  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar position="fixed" sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}>
        <Toolbar>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            University Scheduling System
          </Typography>
          <NotificationBell />
          <Typography variant="body2" sx={{ mr: 2 }}>
            {user.fullName} ({ROLE_LABELS[user.role]})
          </Typography>
          <Button color="inherit" onClick={logout}>
            Log out
          </Button>
        </Toolbar>
      </AppBar>
      <Drawer
        variant="permanent"
        sx={{ width: DRAWER_WIDTH, '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' } }}
      >
        <Toolbar />
        <List>
          <ListItemButton component={NavLink} to="/" end>
            <ListItemText primary="Home" />
          </ListItemButton>
          {visibleItems.map((item) => (
            <ListItemButton key={item.path} component={NavLink} to={item.path}>
              <ListItemText primary={item.label} />
            </ListItemButton>
          ))}
        </List>
      </Drawer>
      <Box component="main" sx={{ flexGrow: 1, p: 3 }}>
        <Toolbar />
        <Outlet />
      </Box>
    </Box>
  );
}
