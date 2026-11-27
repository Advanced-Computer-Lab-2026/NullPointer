import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Button,
  IconButton,
  Link,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import DoneAllOutlinedIcon from '@mui/icons-material/DoneAllOutlined';
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/notifications';
import { getErrorMessage } from '../api/http';
import useAuth from '../hooks/useAuth';
import { notificationLink } from '../utils/notificationLinks';
import { EmptyState, ErrorState, LoadingState, useNotify } from '../ui';
import { palette } from '../ui/themeVars';

dayjs.extend(relativeTime);

const PAGE_SIZE = 10;

// "3 hours ago" for the last week, then the date ("15 Nov 2026, 09:30").
const receivedText = (value) => {
  const date = dayjs(value);
  return dayjs().diff(date, 'day') < 7 ? date.fromNow() : date.format('D MMM YYYY, HH:mm');
};

// REQ-005: the logged-in user's notifications, newest first, in the bell's popover (UI revamp: the notifications page
// became this panel). All or Unread; mark one or all as read; "Load more" pages through older ones.
// REQ-117, 119, 120: a notification about a request opens that request (and is marked as read).
// onNavigate is called when a link is followed, so the popover can close.
export default function NotificationsPanel({ onNavigate }) {
  const notify = useNotify();
  const { user } = useAuth();
  const [show, setShow] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], meta: { page: 1, pages: 0, total: 0 } });
  const [state, setState] = useState({ loading: true, error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [busyId, setBusyId] = useState(null); // the notification being marked, or 'all'
  const unreadOnly = show === 'unread';

  // Page 1 replaces the list; a later page is added under it ("Load more").
  useEffect(() => {
    let active = true;
    getNotifications({ page, limit: PAGE_SIZE, unread: unreadOnly })
      .then((result) => {
        if (!active) return;
        setData((current) =>
          page === 1 ? result : { items: [...current.items, ...result.items], meta: result.meta },
        );
        setState({ loading: false, error: '' });
      })
      .catch((error) => active && setState({ loading: false, error: getErrorMessage(error) }));
    return () => {
      active = false;
    };
  }, [page, unreadOnly, reloadKey]);

  const reload = useCallback(() => {
    setState({ loading: true, error: '' });
    setPage(1);
    setReloadKey((key) => key + 1);
  }, []);

  const markRead = async (notification) => {
    setBusyId(notification._id);
    try {
      await markNotificationRead(notification._id);
      reload();
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    setBusyId('all');
    try {
      const { updated } = await markAllNotificationsRead();
      notify.success(
        updated
          ? `${updated} notification${updated === 1 ? '' : 's'} marked as read`
          : 'Everything was already read',
      );
      reload();
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const changeFilter = (_event, value) => {
    if (!value || value === show) return;
    setState({ loading: true, error: '' });
    setPage(1);
    setShow(value);
  };

  // Opening a notification also marks it as read, so the bell count follows what the user has seen.
  const open = (notification) => {
    if (!notification.isRead) markNotificationRead(notification._id).catch(() => {});
    onNavigate?.();
  };

  const { items, meta } = data;
  const hasMore = meta.pages > page;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
      <Stack
        direction="row"
        sx={(t) => ({
          px: 2,
          py: 1.5,
          gap: 1,
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1.5px dashed',
          borderColor: palette(t).seam ?? palette(t).divider,
        })}
      >
        <Typography variant="h6" component="h2">
          Notifications
        </Typography>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={show}
            onChange={changeFilter}
            aria-label="Show notifications"
          >
            <ToggleButton value="all">All</ToggleButton>
            <ToggleButton value="unread">Unread</ToggleButton>
          </ToggleButtonGroup>
          <Tooltip title="Mark all as read">
            <span>
              <IconButton
                size="small"
                aria-label="Mark all as read"
                loading={busyId === 'all'}
                disabled={Boolean(busyId) && busyId !== 'all'}
                onClick={markAll}
              >
                <DoneAllOutlinedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
      </Stack>

      <Box sx={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
        {state.loading && items.length === 0 && (
          <Box sx={{ p: 2 }}>
            <LoadingState variant="list" rows={3} />
          </Box>
        )}
        {state.error && (
          <Box sx={{ p: 2 }}>
            <ErrorState
              title="Notifications could not be loaded"
              message={state.error}
              onRetry={reload}
            />
          </Box>
        )}
        {!state.loading && !state.error && items.length === 0 && (
          <Box sx={{ p: 2 }}>
            <EmptyState
              title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
              description={
                unreadOnly
                  ? 'You are all caught up. Choose All to see older notifications.'
                  : 'Updates about your requests and schedules will appear here.'
              }
            />
          </Box>
        )}
        {items.map((n) => {
          const link = notificationLink(n, user?.role);
          return (
            <Box
              key={n._id}
              component="article"
              aria-label={n.title}
              sx={(t) => ({
                display: 'flex',
                gap: 1.25,
                px: 2,
                py: 1.25,
                borderBottom: 1,
                borderColor: 'divider',
                bgcolor: n.isRead ? 'transparent' : palette(t).action?.hover,
              })}
            >
              <Box
                aria-label={n.isRead ? 'Read' : 'New'}
                sx={(t) => ({
                  mt: 0.9,
                  flexShrink: 0,
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  bgcolor: n.isRead
                    ? 'transparent'
                    : (palette(t).thread?.main ?? palette(t).primary.main),
                })}
              />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                {link ? (
                  <Link
                    component={RouterLink}
                    to={link}
                    onClick={() => open(n)}
                    underline="hover"
                    color="text.primary"
                    aria-label={`Open: ${n.title}`}
                    sx={{ fontWeight: n.isRead ? 500 : 700, fontSize: 14 }}
                  >
                    {n.title}
                  </Link>
                ) : (
                  <Typography sx={{ fontWeight: n.isRead ? 500 : 700, fontSize: 14 }}>
                    {n.title}
                  </Typography>
                )}
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {n.message}
                </Typography>
                <Typography
                  component="time"
                  dateTime={n.createdAt}
                  title={dayjs(n.createdAt).format('YYYY-MM-DD HH:mm')}
                  sx={(t) => ({
                    fontFamily: t.typography.fontFamilyMono,
                    fontSize: 11.5,
                    color: 'text.secondary',
                  })}
                >
                  {receivedText(n.createdAt)}
                </Typography>
              </Box>
              {!n.isRead && (
                <Tooltip title="Mark as read" placement="left">
                  {/* alignSelf: the row is a flex row, so a plain span stretched to the row's full height and the
                      tooltip showed under the whole notification instead of under the button. */}
                  <Box component="span" sx={{ alignSelf: 'flex-start', display: 'inline-flex' }}>
                    <IconButton
                      size="small"
                      loading={busyId === n._id}
                      disabled={Boolean(busyId) && busyId !== n._id}
                      onClick={() => markRead(n)}
                      aria-label={`Mark as read: ${n.title}`}
                    >
                      <CheckOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Box>
                </Tooltip>
              )}
            </Box>
          );
        })}
        {hasMore && (
          <Box sx={{ p: 1.5, textAlign: 'center' }}>
            <Button
              size="small"
              loading={state.loading && items.length > 0}
              onClick={() => {
                setState({ loading: true, error: '' });
                setPage((current) => current + 1);
              }}
            >
              Load more
            </Button>
          </Box>
        )}
      </Box>
    </Box>
  );
}
