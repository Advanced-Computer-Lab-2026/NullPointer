import { useState } from 'react';
import dayjs from 'dayjs';
import { Button, MenuItem, Stack, TextField } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { getErrorMessage } from '../../api/http';
import { getMyAvailability, saveMyAvailability } from '../../api/advisorMeetings';
import { getFieldErrors } from '../../utils/formErrors';
import { SLOT_DAYS } from '../../utils/constants';
import {
  ConfirmDialog,
  DataTable,
  FormDialog,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
} from '../../ui';
import useRemoteData from '../extraHours/useRemoteData';

const SLOT_MINUTES = 15;
const LAST_START = '23:30'; // the meeting has to end on the same day
const DATE_FORMAT = 'YYYY-MM-DD';
const WEEK_DAYS = 7; // office hours can be added for today and the next 6 days, the week students book in

// "10:45" -> "11:00": every time added is one meeting long.
const endOf = (startTime) => {
  const [h, m] = startTime.split(':').map(Number);
  const end = h * 60 + m + SLOT_MINUTES;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
};
const weekdayOf = (date) => dayjs(date).format('dddd');
const isOfficeDay = (date) => SLOT_DAYS.includes(weekdayOf(date));
const startOf = (date, time) => dayjs(`${date}T${time}`);
// "Saturday 19 Dec 10:00-10:15"
const label = (w) =>
  `${weekdayOf(w.date)} ${dayjs(w.date).format('D MMM')} ${w.startTime}-${w.endTime}`;
const isQuarter = (time) => Number(String(time).split(':')[1]) % SLOT_MINUTES === 0;

// The days the advisor can pick: today and the next 6 days, Saturday to Thursday. Each weekday appears once, so it
// stands for its date this week: on a Sunday, "Saturday" is the coming Saturday.
const weekDates = (now = dayjs()) =>
  Array.from({ length: WEEK_DAYS }, (_, offset) =>
    now.add(offset, 'day').format(DATE_FORMAT),
  ).filter(isOfficeDay);
const emptyForm = () => ({ date: weekDates()[0], startTimes: ['10:00'] });

// The window a start time stands for. Only these fields are sent to the server.
const slotAt = (date, startTime) => ({ date, startTime, endTime: endOf(startTime) });
const toSaved = ({ date, startTime, endTime }) => ({ date, startTime, endTime });

// The 15-minute slots of the saved windows (a window can be longer) that have not started yet, by date and time.
// Each keeps its window. A slot leaves the list once it starts; the server drops the window when its last one does.
const slotsOf = (windows, now = dayjs()) =>
  windows
    .flatMap((window) => {
      const slots = [];
      for (let time = window.startTime; time < window.endTime; time = endOf(time)) {
        if (startOf(window.date, time).isAfter(now)) {
          slots.push({ ...slotAt(window.date, time), day: weekdayOf(window.date), window });
        }
      }
      return slots;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

// The windows without one slot: its window is cut into what is before and after the slot.
const withoutSlot = (windows, slot) =>
  windows.flatMap((window) => {
    if (window !== slot.window) return [toSaved(window)];
    const { date, startTime, endTime } = window;
    return [
      { date, startTime, endTime: slot.startTime },
      { date, startTime: slot.endTime, endTime },
    ].filter((piece) => piece.startTime < piece.endTime);
  });

// Checks the day of the new times. Returns the problem as a text, or null.
function checkDate(date) {
  return weekDates().includes(date) ? null : 'Pick a day.';
}

// Checks one new start time against the rules the server applies. Returns the problem as a text, or null.
function checkStart(date, startTime, windows, now = dayjs()) {
  if (!startTime) return 'Enter a start time.';
  if (!isQuarter(startTime)) return 'Use quarter hours, for example 10:00, 10:15, 10:30 or 10:45.';
  if (startTime > LAST_START) return `The latest start time is ${LAST_START}.`;
  if (!startOf(date, startTime).isAfter(now))
    return 'This time has already started. Pick a later time.';
  const endTime = endOf(startTime);
  const clash = windows.find(
    (w) => w.date === date && startTime < w.endTime && w.startTime < endTime,
  );
  return clash ? `This overlaps ${label(clash)}.` : null;
}

// The first problem in the form, so the advisor sees it on the right field: the date first, then each start time,
// checked also against the ones above it.
function checkForm({ date, startTimes }, windows) {
  const dateProblem = checkDate(date);
  if (dateProblem) return { field: 'date', message: dateProblem };
  const taken = [...windows];
  for (const [index, startTime] of startTimes.entries()) {
    const message = checkStart(date, startTime, taken);
    if (message) return { index, message };
    taken.push(slotAt(date, startTime));
  }
  return null;
}

// Advisor office hours (recipe: list page): the dated times the Advisor is free. Advising students book 15-minute
// meetings inside them; each time is used once and leaves the list when it starts. Adding or removing a time saves
// the whole list at once.
export default function OfficeHoursPage() {
  const notify = useNotify();
  const { data, loading, error, reload } = useRemoteData(getMyAvailability, 'office-hours');
  const windows = data?.windows ?? [];

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [fieldError, setFieldError] = useState(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const openAdd = () => {
    setForm(emptyForm());
    setFieldError(null);
    setFormError('');
    setAdding(true);
  };
  const closeAdd = () => !saving && setAdding(false);
  const changeDate = (event) => {
    setFieldError(null);
    setForm((f) => ({ ...f, date: event.target.value }));
  };
  const setStartTimes = (next) => {
    setFieldError(null);
    setForm((f) => ({ ...f, startTimes: next(f.startTimes) }));
  };
  const changeStart = (index) => (event) => {
    const { value } = event.target;
    setStartTimes((times) => times.map((time, i) => (i === index ? value : time)));
  };
  // The new field starts right after the last one.
  const addSlot = () =>
    setStartTimes((times) => {
      const last = times[times.length - 1];
      const next = last ? endOf(last) : '';
      return [...times, next > LAST_START ? '' : next];
    });
  const removeSlot = (index) => () => setStartTimes((times) => times.filter((_, i) => i !== index));

  const add = async () => {
    const problem = checkForm(form, windows);
    setFieldError(problem);
    if (problem) return;
    setSaving(true);
    setFormError('');
    const added = form.startTimes.map((startTime) => slotAt(form.date, startTime));
    try {
      await saveMyAvailability([...windows.map(toSaved), ...added]);
      const what =
        added.length === 1
          ? label(added[0])
          : `${added.length} slots on ${weekdayOf(form.date)} ${dayjs(form.date).format('D MMM')}`;
      notify.success(`Added ${what}. Your students can book now.`);
      setAdding(false);
      reload();
    } catch (err) {
      const fields = getFieldErrors(err);
      setFormError(Object.values(fields)[0] ?? getErrorMessage(err));
      notify.error('Could not add the time. Check the message in the dialog.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setRemoveBusy(true);
    try {
      await saveMyAvailability(withoutSlot(windows, removing));
      notify.success(`Removed ${label(removing)}. Meetings already booked in it stay booked.`);
      setRemoving(null);
      reload();
    } catch (err) {
      notify.error(`Could not remove the time. ${getErrorMessage(err)}`);
    } finally {
      setRemoveBusy(false);
    }
  };

  const addButton = (
    <Button
      variant="contained"
      startIcon={<AddIcon />}
      onClick={openAdd}
      disabled={loading || Boolean(error)}
    >
      Add time
    </Button>
  );

  const columns = [
    { key: 'day', header: 'Day' },
    { key: 'date', header: 'Date', render: (slot) => dayjs(slot.date).format('D MMM YYYY') },
    { key: 'startTime', header: 'From' },
    { key: 'endTime', header: 'To' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (w) => (
        <Button
          color="error"
          size="small"
          onClick={() => setRemoving(w)}
          aria-label={`Remove ${label(w)}`}
        >
          Remove
        </Button>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Office hours"
        description="The times your advising students can book a 15-minute meeting with you."
        actions={addButton}
      />
      <SectionCard flush>
        <DataTable
          columns={columns}
          rows={slotsOf(windows)}
          getRowId={label}
          loading={loading}
          error={error}
          onRetry={reload}
          emptyTitle="No office hours yet"
          emptyDescription="Add the dates and times you are free. Your advising students can book only these times."
        />
      </SectionCard>

      <FormDialog
        open={adding}
        title="Add office hours"
        submitLabel="Add time"
        loading={saving}
        error={formError}
        onClose={closeAdd}
        onSubmit={add}
        startAction={
          <Button startIcon={<AddIcon />} onClick={addSlot} disabled={saving}>
            Add another slot
          </Button>
        }
      >
        <TextField
          select
          label="Day"
          value={form.date}
          onChange={changeDate}
          required
          error={fieldError?.field === 'date'}
          helperText={fieldError?.field === 'date' ? fieldError.message : undefined}
        >
          {weekDates().map((date) => (
            <MenuItem key={date} value={date}>
              {weekdayOf(date)}
            </MenuItem>
          ))}
        </TextField>
        {form.startTimes.map((startTime, index) => (
          // The fields are controlled and only identified by their place in the list.
          <Stack key={index} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
            <TextField
              label={index === 0 ? 'Start time' : `Start time ${index + 1}`}
              type="time"
              value={startTime}
              onChange={changeStart(index)}
              required
              fullWidth
              slotProps={{ htmlInput: { step: SLOT_MINUTES * 60 }, inputLabel: { shrink: true } }}
              error={fieldError?.index === index}
              helperText={fieldError?.index === index ? fieldError.message : undefined}
            />
            {form.startTimes.length > 1 && (
              <Button
                color="error"
                onClick={removeSlot(index)}
                disabled={saving}
                aria-label={`Remove slot ${index + 1}`}
              >
                Remove
              </Button>
            )}
          </Stack>
        ))}
      </FormDialog>

      <ConfirmDialog
        open={Boolean(removing)}
        title={removing ? `Remove ${label(removing)}?` : ''}
        description="Students can no longer book this time. Meetings already booked in it stay booked."
        confirmLabel="Remove time"
        tone="error"
        loading={removeBusy}
        onConfirm={remove}
        onClose={() => !removeBusy && setRemoving(null)}
      />
    </PageContainer>
  );
}
