import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Button, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import DoneAllOutlinedIcon from '@mui/icons-material/DoneAllOutlined';
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined';
import dayjs from 'dayjs';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../api/notifications';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { notificationLink } from '../../utils/notificationLinks';
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';

const PAGE_SIZE = 10;

// REQ-005: the logged-in user's own notifications, marked as read one by one or all at once.
// REQ-117, 119, 120: each notification about a request opens the page of that request.
export default function NotificationsPage() {
  const notify = useNotify();
  const { user } = useAuth();
  const { values, page, setValue, setPage } = useUrlListState({ show: 'all' });
  const unreadOnly = values.show === 'unread';

  const [data, setData] = useState({ items: [], meta: { page: 1, pages: 0, total: 0 } });
  const [state, setState] = useState({ loading: true, error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [busyId, setBusyId] = useState(null); // the notification being marked, or 'all'

  useEffect(() => {
    let active = true;
    getNotifications({ page, limit: PAGE_SIZE, unread: unreadOnly })
      .then((result) => {
        if (!active) return;
        setData(result);
        setState({ loading: false, error: '' });
      })
      .catch((error) => active && setState({ loading: false, error: getErrorMessage(error) }));
    return () => {
      active = false;
    };
  }, [page, unreadOnly, reloadKey]);

  const reload = useCallback(() => {
    setState({ loading: true, error: '' });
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
      notify.success(updated ? `${updated} notification${updated === 1 ? '' : 's'} marked as read` : 'Everything was already read');
      reload();
    } catch (error) {
      notify.error(getErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const changeFilter = (_event, value) => {
    if (!value || value === values.show) return;
    setState({ loading: true, error: '' });
    setValue('show', value === 'all' ? '' : value);
  };

  const changePage = (next) => {
    setState({ loading: true, error: '' });
    setPage(next);
  };

  // Opening a notification also marks it as read, so the bell count follows what the user has seen.
  const open = (notification) => {
    if (!notification.isRead) markNotificationRead(notification._id).catch(() => {});
  };

  const columns = [
    {
      key: 'status',
      header: 'Status',
      width: 110,
      render: (n) => <StatusChip status={n.isRead ? 'read' : 'new'} label={n.isRead ? 'Read' : 'New'} />,
    },
    {
      key: 'title',
      header: 'Notification',
      render: (n) => (
        <Stack spacing={0.25}>
          <Typography variant="subtitle2" sx={{ fontWeight: n.isRead ? 500 : 700 }}>
            {n.title}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {n.message}
          </Typography>
        </Stack>
      ),
    },
    {
      key: 'createdAt',
      header: 'Received',
      width: 170,
      render: (n) => dayjs(n.createdAt).format('YYYY-MM-DD HH:mm'),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (n) => {
        const link = notificationLink(n, user?.role);
        return (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            {link && (
              <Button
                size="small"
                component={RouterLink}
                to={link}
                startIcon={<OpenInNewOutlinedIcon />}
                onClick={() => open(n)}
                aria-label={`Open: ${n.title}`}
              >
                Open
              </Button>
            )}
            {!n.isRead && (
              <Button
                size="small"
                loading={busyId === n._id}
                disabled={Boolean(busyId) && busyId !== n._id}
                onClick={() => markRead(n)}
                aria-label={`Mark as read: ${n.title}`}
              >
                Mark as read
              </Button>
            )}
          </Stack>
        );
      },
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Notifications"
        description="Updates about your requests, schedules and decisions. Open one to go to the request it is about."
        actions={
          <Button
            variant="outlined"
            startIcon={<DoneAllOutlinedIcon />}
            loading={busyId === 'all'}
            disabled={Boolean(busyId) && busyId !== 'all'}
            onClick={markAll}
          >
            Mark all as read
          </Button>
        }
      />
      <SectionCard
        title={unreadOnly ? 'Unread notifications' : 'All notifications'}
        description="Newest first."
        flush
        actions={
          <ToggleButtonGroup
            size="small"
            exclusive
            value={values.show}
            onChange={changeFilter}
            aria-label="Show notifications"
          >
            <ToggleButton value="all">All</ToggleButton>
            <ToggleButton value="unread">Unread</ToggleButton>
          </ToggleButtonGroup>
        }
      >
        <DataTable
          columns={columns}
          rows={data.items}
          getRowId={(n) => n._id}
          loading={state.loading}
          error={state.error}
          onRetry={reload}
          meta={data.meta}
          onPageChange={changePage}
          emptyTitle={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
          emptyDescription={
            unreadOnly
              ? 'You are all caught up. Choose All to see older notifications.'
              : 'Updates about your requests and schedules will appear here.'
          }
        />
      </SectionCard>
    </PageContainer>
  );
}
