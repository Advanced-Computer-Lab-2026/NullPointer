import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Badge, Drawer, IconButton, Popover, Tooltip, useMediaQuery } from '@mui/material';
import NotificationsIcon from '@mui/icons-material/Notifications';
import { getUnreadCount, NOTIFICATIONS_CHANGED } from '../api/notifications';
import NotificationsPanel from './NotificationsPanel';

const REFRESH_MS = 60 * 1000;
const OPEN_PARAM = 'notifications'; // /?notifications=open opens the panel (the old /notifications page redirects here)

// REQ-005: bell in the top bar. Shows how many notifications are unread and opens them in a popover (a full-height
// drawer on phones). UI revamp: this replaces the Notifications page and its sidebar link.
export default function NotificationBell() {
  const [count, setCount] = useState(0);
  const [anchor, setAnchor] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const phone = useMediaQuery('(max-width:599.95px)');

  const refresh = useCallback(() => {
    getUnreadCount()
      .then(setCount)
      .catch(() => {}); // the bell must never break the page; the panel shows real errors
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

  // A link to /?notifications=open (the old page's address) opens the panel once, then the parameter is removed.
  const [button, setButton] = useState(null);
  const wantsOpen = new URLSearchParams(location.search).get(OPEN_PARAM) === 'open';
  if (wantsOpen && button && !anchor) setAnchor(button);
  useEffect(() => {
    if (!wantsOpen) return;
    const params = new URLSearchParams(location.search);
    params.delete(OPEN_PARAM);
    const search = params.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : '' },
      { replace: true },
    );
  }, [wantsOpen, location.pathname, location.search, navigate]);

  // The tooltip shows on hover only (not when focus comes back to the bell as the panel closes) and never while the
  // panel is open, so it does not sit over the panel after a click.
  const [tipOpen, setTipOpen] = useState(false);
  const close = () => setAnchor(null);
  const open = Boolean(anchor);
  const panel = <NotificationsPanel onNavigate={close} />;

  return (
    <>
      <Tooltip
        title="Notifications"
        open={tipOpen && !open}
        onOpen={() => setTipOpen(true)}
        onClose={() => setTipOpen(false)}
        disableFocusListener
      >
        <IconButton
          ref={setButton}
          color="inherit"
          onClick={(event) => {
            setTipOpen(false);
            setAnchor(event.currentTarget);
          }}
          aria-label={`Notifications (${count} unread)`}
          aria-haspopup="dialog"
          aria-expanded={open}
          sx={{ mr: 1 }}
        >
          <Badge badgeContent={count} color="error">
            <NotificationsIcon />
          </Badge>
        </IconButton>
      </Tooltip>
      {phone ? (
        <Drawer
          anchor="right"
          open={open}
          onClose={close}
          slotProps={{ paper: { sx: { width: '100%', maxWidth: 420 } } }}
        >
          {panel}
        </Drawer>
      ) : (
        <Popover
          open={open}
          anchorEl={anchor}
          onClose={close}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{
            paper: {
              sx: { width: 420, maxWidth: 'calc(100vw - 24px)', height: 'min(560px, 75vh)', mt: 1 },
            },
          }}
        >
          {panel}
        </Popover>
      )}
    </>
  );
}
