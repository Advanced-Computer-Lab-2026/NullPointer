import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { Badge, IconButton } from '@mui/material';
import NotificationsIcon from '@mui/icons-material/Notifications';
import { getUnreadCount, NOTIFICATIONS_CHANGED } from '../api/notifications';

const REFRESH_MS = 60 * 1000;

// REQ-005: bell in the top bar. Shows how many notifications are unread and opens the notifications page.
export default function NotificationBell() {
  const [count, setCount] = useState(0);
  const location = useLocation();

  const refresh = useCallback(() => {
    getUnreadCount()
      .then(setCount)
      .catch(() => {}); // the bell must never break the page; the notifications page shows real errors
  }, []);

  // Refresh when the page changes, after notifications were marked as read, and once a minute.
  useEffect(() => {
    refresh();
  }, [refresh, location.pathname]);

  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, refresh);
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      window.removeEventListener(NOTIFICATIONS_CHANGED, refresh);
      clearInterval(timer);
    };
  }, [refresh]);

  return (
    <IconButton
      color="inherit"
      component={RouterLink}
      to="/notifications"
      aria-label={`Notifications (${count} unread)`}
      sx={{ mr: 1 }}
    >
      <Badge badgeContent={count} color="error">
        <NotificationsIcon />
      </Badge>
    </IconButton>
  );
}
