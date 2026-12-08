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
import { minutesBetween } from './format';

const SLOT_MINUTES = 15;
const EMPTY = { day: 'Sunday', startTime: '10:00', endTime: '11:00' };
const label = (w) => `${w.day} ${w.startTime}-${w.endTime}`;
const isQuarter = (time) => Number(String(time).split(':')[1]) % SLOT_MINUTES === 0;

// Checks one new window against the rules the server applies, so the advisor sees the problem in the dialog.
function checkWindow(form, windows) {
  if (!form.startTime || !form.endTime)
    return { field: 'startTime', message: 'Enter a start and an end time.' };
  if (minutesBetween(form.startTime, form.endTime) <= 0) {
    return { field: 'endTime', message: 'The end time must be after the start time.' };
  }
  if (!isQuarter(form.startTime) || !isQuarter(form.endTime)) {
    return {
      field: 'startTime',
      message: 'Use quarter hours, for example 10:00, 10:15, 10:30 or 10:45.',
    };
  }
  const clash = windows.find(
    (w) => w.day === form.day && form.startTime < w.endTime && w.startTime < form.endTime,
  );
  if (clash) return { field: 'startTime', message: `This overlaps ${label(clash)}.` };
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
  const change = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  const add = async () => {
    const problem = checkWindow(form, windows);
    setFieldError(problem);
    if (problem) return;
    setSaving(true);
    setFormError('');
    try {
      await saveMyAvailability([...windows, form]);
      notify.success(`Added ${label(form)}. Your students can book it now.`);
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
      await saveMyAvailability(windows.filter((w) => w !== removing));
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
      key: 'meetings',
      header: '15-minute meetings',
      align: 'right',
      render: (w) => Math.floor(minutesBetween(w.startTime, w.endTime) / SLOT_MINUTES),
    },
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
        description="Saturday to Thursday, Cairo time. Students see these times for the next 14 days."
        flush
      >
        <DataTable
          columns={columns}
          rows={windows}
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
      >
        <TextField select label="Day" value={form.day} onChange={change('day')} required>
          {SLOT_DAYS.map((day) => (
            <MenuItem key={day} value={day}>
              {day}
            </MenuItem>
          ))}
        </TextField>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            label="From"
            type="time"
            value={form.startTime}
            onChange={change('startTime')}
            required
            fullWidth
            slotProps={{ htmlInput: { step: SLOT_MINUTES * 60 }, inputLabel: { shrink: true } }}
            error={fieldError?.field === 'startTime'}
            helperText={
              fieldError?.field === 'startTime'
                ? fieldError.message
                : 'Quarter hours, for example 10:15.'
            }
          />
          <TextField
            label="To"
            type="time"
            value={form.endTime}
            onChange={change('endTime')}
            required
            fullWidth
            slotProps={{ htmlInput: { step: SLOT_MINUTES * 60 }, inputLabel: { shrink: true } }}
            error={fieldError?.field === 'endTime'}
            helperText={fieldError?.field === 'endTime' ? fieldError.message : ' '}
          />
        </Stack>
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
