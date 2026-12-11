import { useState } from 'react';
import { Button, MenuItem, Stack, TextField } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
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
const EMPTY = { day: 'Sunday', startTimes: ['10:00'] };
const LAST_START = '23:30'; // the meeting has to end on the same day

// "10:45" -> "11:00": every time added is one meeting long.
const endOf = (startTime) => {
  const [h, m] = startTime.split(':').map(Number);
  const end = h * 60 + m + SLOT_MINUTES;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
};
const label = (w) => `${w.day} ${w.startTime}-${w.endTime}`;
const isQuarter = (time) => Number(String(time).split(':')[1]) % SLOT_MINUTES === 0;

// The window a start time stands for.
const slotAt = (day, startTime) => ({ day, startTime, endTime: endOf(startTime) });

// The 15-minute slots of the saved windows (a window can be longer), by day and time. Each keeps its window.
const slotsOf = (windows) =>
  windows
    .flatMap((window) => {
      const slots = [];
      for (let time = window.startTime; time < window.endTime; time = endOf(time)) {
        slots.push({ ...slotAt(window.day, time), window });
      }
      return slots;
    })
    .sort(
      (a, b) =>
        SLOT_DAYS.indexOf(a.day) - SLOT_DAYS.indexOf(b.day) ||
        a.startTime.localeCompare(b.startTime),
    );

// The windows without one slot: its window is cut into what is before and after the slot.
const withoutSlot = (windows, slot) =>
  windows.flatMap((window) => {
    if (window !== slot.window) return [window];
    const { day, startTime, endTime } = window;
    return [
      { day, startTime, endTime: slot.startTime },
      { day, startTime: slot.endTime, endTime },
    ].filter((piece) => piece.startTime < piece.endTime);
  });

// Checks one new start time against the rules the server applies. Returns the problem as a text, or null.
function checkStart(day, startTime, windows) {
  if (!startTime) return 'Enter a start time.';
  if (!isQuarter(startTime)) return 'Use quarter hours, for example 10:00, 10:15, 10:30 or 10:45.';
  if (startTime > LAST_START) return `The latest start time is ${LAST_START}.`;
  const endTime = endOf(startTime);
  const clash = windows.find(
    (w) => w.day === day && startTime < w.endTime && w.startTime < endTime,
  );
  return clash ? `This overlaps ${label(clash)}.` : null;
}

// The first problem among the new start times, so the advisor sees it on the right field. Each one is also checked
// against the ones above it.
function checkSlots({ day, startTimes }, windows) {
  const taken = [...windows];
  for (const [index, startTime] of startTimes.entries()) {
    const message = checkStart(day, startTime, taken);
    if (message) return { index, message };
    taken.push(slotAt(day, startTime));
  }
  return null;
}

// Advisor office hours (recipe: list page): the Advisor's weekly availability. Advising students book 15-minute
// meetings inside these times. Adding or removing a time saves the whole list at once.
export default function OfficeHoursPage() {
  const notify = useNotify();
  const { data, loading, error, reload } = useRemoteData(getMyAvailability, 'office-hours');
  const windows = data?.windows ?? [];

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [fieldError, setFieldError] = useState(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const openAdd = () => {
    setForm(EMPTY);
    setFieldError(null);
    setFormError('');
    setAdding(true);
  };
  const closeAdd = () => !saving && setAdding(false);
  const changeDay = (event) => setForm((f) => ({ ...f, day: event.target.value }));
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
    const problem = checkSlots(form, windows);
    setFieldError(problem);
    if (problem) return;
    setSaving(true);
    setFormError('');
    const added = form.startTimes.map((startTime) => slotAt(form.day, startTime));
    try {
      await saveMyAvailability([...windows, ...added]);
      const what = added.length === 1 ? label(added[0]) : `${added.length} slots on ${form.day}`;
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
        description="The weekly times your advising students can book a 15-minute meeting with you."
        actions={addButton}
      />
      <SectionCard
        icon={ScheduleOutlinedIcon}
        title="Weekly availability"
        description="Saturday to Thursday, Cairo time. Students see these times for the next 7 days."
        flush
      >
        <DataTable
          columns={columns}
          rows={slotsOf(windows)}
          getRowId={label}
          loading={loading}
          error={error}
          onRetry={reload}
          emptyTitle="No office hours yet"
          emptyDescription="Add the times you are free each week. Your advising students can book only inside them."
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
        <TextField select label="Day" value={form.day} onChange={changeDay} required>
          {SLOT_DAYS.map((day) => (
            <MenuItem key={day} value={day}>
              {day}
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
              helperText={
                fieldError?.index === index
                  ? fieldError.message
                  : `One ${SLOT_MINUTES}-minute meeting. Quarter hours, for example 10:15.`
              }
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
