import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Pagination,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../api/notifications';
import { getErrorMessage } from '../../api/http';

// REQ-005: the logged-in user's own notifications; they can be marked as read one by one or all at once.
export default function NotificationsPage() {
  const [filter, setFilter] = useState('all'); // 'all' | 'unread'
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, pages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [reloadKey, setReloadKey] = useState(0); // bump to fetch the list again

  useEffect(() => {
    let active = true;
    getNotifications({ page, unread: filter === 'unread' })
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setMeta(result.meta);
        setError('');
      })
      .catch((e) => active && setError(getErrorMessage(e)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [page, filter, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  const handleMarkRead = (id) =>
    markNotificationRead(id)
      .then(reload)
      .catch((e) => setError(getErrorMessage(e)));

  const handleMarkAllRead = () =>
    markAllNotificationsRead()
      .then(reload)
      .catch((e) => setError(getErrorMessage(e)));

  const handleFilter = (_event, value) => {
    if (!value) return;
    setLoading(true);
    setFilter(value);
    setPage(1);
  };

  const handlePage = (_event, value) => {
    setLoading(true);
    setPage(value);
  };

  return (
    <>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Typography variant="h5" component="h1">
          Notifications
        </Typography>
        <Button variant="outlined" onClick={handleMarkAllRead}>
          Mark all as read
        </Button>
      </Stack>

      <ToggleButtonGroup size="small" exclusive value={filter} onChange={handleFilter} sx={{ mb: 2 }}>
        <ToggleButton value="all">All</ToggleButton>
        <ToggleButton value="unread">Unread</ToggleButton>
      </ToggleButtonGroup>

      {loading && <CircularProgress sx={{ display: 'block', my: 2 }} />}
      {error && <Alert severity="error">{error}</Alert>}
      {!loading && !error && items.length === 0 && (
        <Alert severity="info">
          {filter === 'unread' ? 'You have no unread notifications.' : 'You have no notifications.'}
        </Alert>
      )}

      {!loading && items.length > 0 && (
        <Paper sx={{ maxWidth: 800 }}>
          {items.map((n, index) => (
            <Box key={n._id}>
              {index > 0 && <Divider />}
              <Stack
                direction="row"
                spacing={2}
                alignItems="flex-start"
                sx={{ p: 2, bgcolor: n.isRead ? 'transparent' : 'action.hover' }}
              >
                <Box sx={{ flexGrow: 1 }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography variant="subtitle1" sx={{ fontWeight: n.isRead ? 400 : 700 }}>
                      {n.title}
                    </Typography>
                    {!n.isRead && <Chip label="New" size="small" color="primary" />}
                  </Stack>
                  <Typography variant="body2">{n.message}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {dayjs(n.createdAt).format('YYYY-MM-DD HH:mm')}
                  </Typography>
                </Box>
                {!n.isRead && (
                  <Button size="small" onClick={() => handleMarkRead(n._id)}>
                    Mark as read
                  </Button>
                )}
              </Stack>
            </Box>
          ))}
        </Paper>
      )}

      {meta.pages > 1 && (
        <Pagination
          sx={{ mt: 2 }}
          count={meta.pages}
          page={page}
          onChange={handlePage}
        />
      )}
    </>
  );
}
