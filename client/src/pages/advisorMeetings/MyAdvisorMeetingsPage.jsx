import { useState } from 'react';
import { Button, Stack } from '@mui/material';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import { getErrorMessage } from '../../api/http';
import {
  bookMeeting,
  cancelMeeting,
  getMySlots,
  listMyMeetings,
  rescheduleMeeting,
} from '../../api/advisorMeetings';
import {
  ConfirmDialog,
  DataTable,
  DetailsList,
  EmptyState,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
  useUrlListState,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';
import FreeTimes from './FreeTimes';
import { formatDay, formatWhen } from './format';

// Advisor office hours, student side (recipe: request page): the advising student books a 15-minute meeting with
// their advisor in a free time, and cancels or reschedules it until 2 hours before it starts. One upcoming meeting
// at a time. Below, every meeting they had, newest first.
export default function MyAdvisorMeetingsPage() {
  const notify = useNotify();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  const { page, setPage } = useUrlListState({});
  const slots = useRemoteData(getMySlots, `slots#${version}`);
  const history = useRemoteData(() => listMyMeetings({ page }), `${page}#${version}`);

  const [booking, setBooking] = useState(null); // { slot, day }
  const [bookBusy, setBookBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveTo, setMoveTo] = useState(null);
  const [moveError, setMoveError] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);

  const data = slots.data;
  const advisorName = data?.advisor?.name;
  const upcoming = data?.upcoming;
  const cutoff = data?.changeCutoffHours ?? 2;

  const book = async () => {
    setBookBusy(true);
    try {
      await bookMeeting(booking.slot.startAt);
      notify.success(
        `Booked ${formatDay(booking.day.date)} at ${booking.slot.time} with ${advisorName}.`,
      );
      setBooking(null);
      refresh();
    } catch (err) {
      notify.error(`Could not book this time. ${getErrorMessage(err)}`);
      setBooking(null);
      refresh();
    } finally {
      setBookBusy(false);
    }
  };

  const cancel = async () => {
    setCancelBusy(true);
    try {
      await cancelMeeting(upcoming.id);
      notify.success('Meeting cancelled. The time is free again, and you can book another one.');
      setCancelOpen(false);
      refresh();
    } catch (err) {
      notify.error(`Could not cancel the meeting. ${getErrorMessage(err)}`);
    } finally {
      setCancelBusy(false);
    }
  };

  const openMove = () => {
    setMoveTo(null);
    setMoveError('');
    setMoving(true);
  };

  const move = async () => {
    if (!moveTo) {
      setMoveError('Pick a new time.');
      return;
    }
    setMoveBusy(true);
    setMoveError('');
    try {
      await rescheduleMeeting(upcoming.id, moveTo.slot.startAt);
      notify.success(`Meeting moved to ${formatDay(moveTo.day.date)} at ${moveTo.slot.time}.`);
      setMoving(false);
      refresh();
    } catch (err) {
      setMoveError(getErrorMessage(err));
      notify.error('Could not move the meeting. Check the message in the dialog.');
    } finally {
      setMoveBusy(false);
    }
  };

  const description = advisorName
    ? `Book a 15-minute meeting with your advisor, ${advisorName}. You can cancel or reschedule until ${cutoff} hours before it starts.`
    : 'Book a 15-minute meeting with your advisor.';

  const freeTimesSection = () => {
    if (data.blockedReason === 'no_advisor') {
      return (
        <EmptyState
          title="You do not have an advisor yet"
          description="When an advisor is assigned to you, their free times appear here."
        />
      );
    }
    if (!data.days.length) {
      return (
        <EmptyState
          title={`No free times in the next ${data.bookingWindowDays} days`}
          description="Your advisor has no free office hours right now. Check again later."
        />
      );
    }
    return (
      <FreeTimes
        days={data.days}
        selected={booking?.slot.startAt}
        onPick={(slot, day) => setBooking({ slot, day })}
      />
    );
  };

  const columns = [
    { key: 'startAt', header: 'When', render: (row) => formatWhen(row.startAt) },
    { key: 'advisor', header: 'Advisor', render: (row) => row.advisor?.name ?? '-' },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
  ];

  return (
    <PageContainer>
      <PageHeader title="Advisor meetings" description={description} />

      {slots.loading && <LoadingState variant="sections" />}
      {!slots.loading && slots.error && <ErrorState message={slots.error} onRetry={slots.reload} />}

      {data && !slots.loading && upcoming && (
        <SectionCard
          icon={EventAvailableOutlinedIcon}
          title="Your next meeting"
          description={formatWhen(upcoming.startAt)}
          actions={
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" onClick={openMove} disabled={!upcoming.canReschedule}>
                Reschedule
              </Button>
              <Button
                variant="outlined"
                color="error"
                onClick={() => setCancelOpen(true)}
                disabled={!upcoming.canCancel}
              >
                Cancel meeting
              </Button>
            </Stack>
          }
        >
          <Stack spacing={2}>
            {!upcoming.canCancel && (
              <InlineAlert severity="info">
                {`It starts in less than ${cutoff} hours, so it can no longer be cancelled or rescheduled.`}
              </InlineAlert>
            )}
            <DetailsList
              items={[
                { label: 'Status', value: <StatusChip status={upcoming.status} /> },
                { label: 'Advisor', value: upcoming.advisor?.name ?? '-' },
                { label: 'Length', value: `${data.slotMinutes} minutes` },
                { label: 'Change until', value: formatWhen(upcoming.changeDeadline) },
              ]}
            />
          </Stack>
        </SectionCard>
      )}

      {data && !slots.loading && !upcoming && (
        <SectionCard
          icon={EventOutlinedIcon}
          title="Book a meeting"
          description="Pick a free time. Times are in Cairo time."
        >
          {freeTimesSection()}
        </SectionCard>
      )}

      <SectionCard icon={HistoryOutlinedIcon} title="Your meetings" flush>
        <DataTable
          columns={columns}
          rows={history.data?.items ?? []}
          loading={history.loading}
          error={history.error}
          onRetry={history.reload}
          meta={history.data?.meta ?? null}
          onPageChange={setPage}
          emptyTitle="No meetings yet"
          emptyDescription="The meetings you book, cancel or attend appear here."
        />
      </SectionCard>

      <ConfirmDialog
        open={Boolean(booking)}
        title={booking ? `Book ${formatDay(booking.day.date)} at ${booking.slot.time}?` : ''}
        description={`A ${data?.slotMinutes ?? 15}-minute meeting with ${advisorName ?? 'your advisor'}. You can cancel or reschedule until ${cutoff} hours before it starts.`}
        confirmLabel="Book meeting"
        loading={bookBusy}
        onConfirm={book}
        onClose={() => !bookBusy && setBooking(null)}
      />

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this meeting?"
        description={`Your meeting on ${upcoming ? formatWhen(upcoming.startAt) : ''} is cancelled and the time is freed for other students. You can book a new time afterwards.`}
        confirmLabel="Cancel meeting"
        cancelLabel="Keep meeting"
        tone="error"
        loading={cancelBusy}
        onConfirm={cancel}
        onClose={() => !cancelBusy && setCancelOpen(false)}
      />

      <FormDialog
        open={moving}
        title="Reschedule your meeting"
        submitLabel="Move meeting"
        loading={moveBusy}
        error={moveError}
        maxWidth="md"
        onClose={() => !moveBusy && setMoving(false)}
        onSubmit={move}
      >
        <InlineAlert severity="info">
          {`Now: ${upcoming ? formatWhen(upcoming.startAt) : '-'}. Pick a new time; your current time is freed.`}
        </InlineAlert>
        {data?.days?.length ? (
          <FreeTimes
            days={data.days}
            selected={moveTo?.slot.startAt}
            onPick={(slot, day) => setMoveTo({ slot, day })}
            disabled={moveBusy}
          />
        ) : (
          <EmptyState
            title="No other free times"
            description="Your advisor has no other free time in the next days. Keep your meeting or cancel it."
          />
        )}
      </FormDialog>
    </PageContainer>
  );
}
