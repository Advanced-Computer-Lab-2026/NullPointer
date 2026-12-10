import { useCallback, useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { Button, Stack, Typography } from '@mui/material';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import {
  connectCalendar,
  disconnectCalendar,
  getCalendarAuthUrl,
  getCalendarStatus,
  syncCalendar,
} from '../../api/calendar';
import { getErrorMessage } from '../../api/http';
import { plural, syncMessage } from '../../utils/calendarSync';
import {
  ConfirmDialog,
  DetailsList,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  StatusChip,
  useNotify,
} from '../../ui';

// REQ-116: connect Google Calendar with OAuth and sync the processed schedule into it, from My schedule.
// Mounted while open. `callback` is { code, state } when Google has just sent the student back to My schedule:
// the dialog then finishes the connection and runs the first sync on its own.
const PROVIDER = 'google';
const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY') : null);
const formatDateTime = (value) => (value ? dayjs(value).format('D MMM YYYY, HH:mm') : 'Not synced yet');

function teachingPeriod(term) {
  if (!term?.teachingStart || !term?.teachingEnd) return null;
  return `${formatDate(term.teachingStart)} to ${formatDate(term.teachingEnd)}`;
}

export default function CalendarSyncDialog({ onClose, callback = null }) {
  const notify = useNotify();
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(callback ? 'connect' : '');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const mounted = useRef(false);
  const started = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Sets state only while the dialog is open (the requests may finish after it closed).
  const safe = (fn) => (...args) => mounted.current && fn(...args);

  // Loads the connection status. State changes only when the answer arrives.
  const refresh = useCallback(
    () =>
      getCalendarStatus()
        .then((data) => {
          if (!mounted.current) return;
          setStatus(data);
          setLoadError('');
        })
        .catch((err) => {
          if (mounted.current) setLoadError(getErrorMessage(err));
        }),
    [],
  );

  const runSync = useCallback(async () => {
    const result = await syncCalendar(PROVIDER);
    notify.success(syncMessage(result));
  }, [notify]);

  // Once per opening (React's development double run included): finish Google's answer, or just load the status.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!callback) {
      refresh();
      return;
    }
    (async () => {
      try {
        await connectCalendar(PROVIDER, callback);
        notify.success('Google Calendar connected.');
        await runSync();
      } catch (err) {
        if (mounted.current) setActionError(getErrorMessage(err));
      } finally {
        if (mounted.current) setBusy('');
        await refresh();
      }
    })();
  }, [callback, notify, refresh, runSync]);

  const google = status?.providers?.find((p) => p.provider === PROVIDER);
  const schedule = status?.schedule;

  const startConnect = async () => {
    setBusy('connect');
    setActionError('');
    try {
      const { url } = await getCalendarAuthUrl(PROVIDER);
      window.location.assign(url); // Google's own sign-in page; it sends the student back to My schedule
    } catch (err) {
      safe(setActionError)(getErrorMessage(err));
      safe(setBusy)('');
    }
  };

  const sync = async () => {
    setBusy('sync');
    setActionError('');
    try {
      await runSync();
    } catch (err) {
      safe(setActionError)(getErrorMessage(err));
    } finally {
      safe(setBusy)('');
      await refresh();
    }
  };

  const disconnect = async () => {
    setBusy('disconnect');
    setActionError('');
    try {
      const { removedEvents, failedEvents } = await disconnectCalendar(PROVIDER);
      if (failedEvents) {
        notify.warning(
          `Google Calendar disconnected. ${plural(failedEvents, 'event')} could not be removed; delete them in Google Calendar.`,
        );
      } else {
        notify.success(`Google Calendar disconnected. ${plural(removedEvents, 'event')} removed from your calendar.`);
      }
      safe(setConfirmOpen)(false);
    } catch (err) {
      notify.error(getErrorMessage(err));
    } finally {
      safe(setBusy)('');
      await refresh();
    }
  };

  const retryLoad = () => {
    setLoadError('');
    setStatus(null);
    refresh();
  };

  // What the main button does in each state.
  let view = 'loading';
  if (loadError) view = 'error';
  else if (busy === 'connect' && callback && !status) view = 'connecting';
  else if (google && !google.configured) view = 'not_set_up';
  else if (google?.needsReconnect) view = 'reconnect';
  else if (google?.connected) view = 'connected';
  else if (google) view = 'not_connected';

  const submit = {
    loading: { label: 'Sync now', action: () => {} },
    connecting: { label: 'Sync now', action: () => {} },
    error: { label: 'Try again', action: retryLoad },
    not_set_up: { label: 'Check again', action: retryLoad },
    reconnect: { label: 'Connect again', action: startConnect },
    connected: { label: 'Sync now', action: sync },
    not_connected: { label: 'Connect Google Calendar', action: startConnect },
  }[view];

  const whatIsSynced = [
    { label: 'What is added', value: 'Each lecture, tutorial and lab as a weekly repeating event, and each final exam once it is published' },
    { label: 'Teaching period', value: teachingPeriod(schedule?.term) },
    { label: 'Time zone', value: `Cairo time (${status?.timezone ?? 'Africa/Cairo'})` },
    { label: 'Calendar', value: 'Your main Google calendar' },
  ];

  return (
    <>
      <FormDialog
        open
        title="Google Calendar"
        onClose={onClose}
        onSubmit={submit.action}
        submitLabel={submit.label}
        loading={Boolean(busy) || view === 'loading' || view === 'connecting'}
        error={actionError}
      >
        {view === 'loading' && <LoadingState variant="list" rows={3} />}

        {view === 'connecting' && (
          <Stack spacing={2}>
            <Typography color="text.secondary">Connecting your Google account and adding your classes…</Typography>
            <LoadingState variant="list" rows={2} />
          </Stack>
        )}

        {view === 'error' && (
          // The dialog's main button is "Try again", so the error state needs no button of its own.
          <ErrorState title="Could not load your calendar connection" message={loadError} />
        )}

        {view === 'not_set_up' && (
          <InlineAlert severity="info" title="Not available yet">
            Google Calendar sync is not set up on this server yet. Ask the administrator to add the Google settings.
          </InlineAlert>
        )}

        {view === 'not_connected' && (
          <>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <StatusChip status="not_connected" label="Not connected" />
            </Stack>
            <Typography color="text.secondary">
              Add your processed schedule and your final exams to Google Calendar. You sign in on Google&apos;s own page; this app never
              sees or stores your Google password.
            </Typography>
            <DetailsList items={whatIsSynced} />
          </>
        )}

        {view === 'reconnect' && (
          <>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <StatusChip status="needs_reconnect" label="Connect again" />
            </Stack>
            <InlineAlert severity="warning" title="Your Google connection has expired">
              Google no longer accepts this app&apos;s access, for example because it was removed in your Google
              account. Connect again to keep your calendar up to date.
            </InlineAlert>
          </>
        )}

        {view === 'connected' && (
          <>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <StatusChip status="connected" label="Connected" />
            </Stack>
            {google.changedSinceSync && (
              <InlineAlert severity="warning" title="Your schedule changed since the last sync">
                Sync now to update your Google Calendar.
              </InlineAlert>
            )}
            {!google.lastSyncedAt && (
              <InlineAlert severity="info">Your classes are not in your calendar yet. Select Sync now.</InlineAlert>
            )}
            <DetailsList
              items={[
                { label: 'Google account', value: google.accountEmail },
                { label: 'Last synced', value: formatDateTime(google.lastSyncedAt) },
                { label: 'Events in your calendar', value: String(google.eventCount) },
                { label: 'Time zone', value: `Cairo time (${status.timezone})` },
              ]}
            />
          </>
        )}

        {(view === 'connected' || view === 'reconnect') && (
          <Stack direction="row" sx={{ justifyContent: 'flex-start' }}>
            <Button
              variant="outlined"
              color="error"
              startIcon={<LinkOffIcon />}
              onClick={() => setConfirmOpen(true)}
              disabled={Boolean(busy)}
            >
              Disconnect
            </Button>
          </Stack>
        )}
      </FormDialog>

      <ConfirmDialog
        open={confirmOpen}
        title="Disconnect Google Calendar?"
        description={`The ${plural(google?.eventCount ?? 0, 'event')} this app added are deleted from your Google Calendar and the app loses access to it. Your schedule here does not change, and you can connect again at any time.`}
        confirmLabel="Disconnect"
        tone="error"
        loading={busy === 'disconnect'}
        onClose={() => setConfirmOpen(false)}
        onConfirm={disconnect}
      />
    </>
  );
}
