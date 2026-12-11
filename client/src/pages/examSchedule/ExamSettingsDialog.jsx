import { useState } from 'react';
import { Box, Button, Chip, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import { getErrorMessage } from '../../api/http';
import { generateExamSchedule } from '../../api/examSchedules';
import { getFieldErrors } from '../../utils/formErrors';
import { FormDialog, InlineAlert, useNotify } from '../../ui';
import {
  EMPTY_ROOM,
  MAX_PERIODS,
  MAX_ROOMS,
  SCHEDULE_STATUS,
  WEEKDAYS,
  buildGeneratePayload,
  formatShortDate,
  initialForm,
  nextPeriod,
  plural,
  sortWeekdays,
  totalCapacity,
  validateSettings,
} from './examScheduleOptions';

const shrink = { inputLabel: { shrink: true } };

function Group({ title, children }) {
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2" component="h3">
        {title}
      </Typography>
      {children}
    </Stack>
  );
}

// The exam period and rooms, and "Generate". Opened from the page header; the form starts from the saved settings
// (or the term's defaults) each time it opens.
export default function ExamSettingsDialog({ termId, schedule, defaults, onClose, onGenerated }) {
  const notify = useNotify();
  const [form, setForm] = useState(() => initialForm(schedule, defaults));
  const [holiday, setHoliday] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const hasDraft = schedule?.status === SCHEDULE_STATUS.DRAFT;

  const change = (field, value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setFieldErrors((e) => ({ ...e, [field]: undefined }));
  };
  const changeAt = (field, index, key, value) =>
    change(
      field,
      form[field].map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    );
  const addHoliday = () => {
    if (!holiday) return;
    if (!form.excludedDates.includes(holiday)) change('excludedDates', [...form.excludedDates, holiday].sort());
    setHoliday('');
  };

  const generate = async () => {
    const errors = validateSettings(form);
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      setFormError('Check the highlighted fields.');
      return;
    }
    setSaving(true);
    setFormError('');
    setFieldErrors({});
    try {
      const next = await generateExamSchedule(buildGeneratePayload(termId, form));
      const clashes = next?.summary?.clashes ?? 0;
      notify.success(
        clashes ? `Timetable generated with ${plural(clashes, 'clash', 'clashes')}` : 'Timetable generated with no clashes',
      );
      onGenerated(next);
    } catch (err) {
      const errors = getFieldErrors(err);
      setFieldErrors(errors);
      const message =
        errors._general ?? (Object.keys(errors).length ? 'Could not generate. Check the highlighted fields.' : getErrorMessage(err));
      setFormError(message);
      notify.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open
      maxWidth="md"
      title="Exam period and rooms"
      submitLabel={schedule ? 'Generate again' : 'Generate timetable'}
      loading={saving}
      error={formError}
      onClose={onClose}
      onSubmit={generate}
    >
      {hasDraft && (
        <InlineAlert severity="warning">This replaces the current draft. Pinned exams stay where they are.</InlineAlert>
      )}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' } }}>
        <TextField
          type="date"
          label="Start date"
          required
          value={form.startDate}
          onChange={(e) => change('startDate', e.target.value)}
          error={!!fieldErrors.startDate}
          helperText={fieldErrors.startDate}
          slotProps={{ ...shrink, htmlInput: { max: form.endDate || undefined } }}
        />
        <TextField
          type="date"
          label="End date"
          required
          value={form.endDate}
          onChange={(e) => change('endDate', e.target.value)}
          error={!!fieldErrors.endDate}
          helperText={fieldErrors.endDate}
          slotProps={{ ...shrink, htmlInput: { min: form.startDate || undefined } }}
        />
        <TextField
          select
          label="Days off"
          value={form.excludedWeekdays}
          onChange={(e) => change('excludedWeekdays', e.target.value)}
          error={!!fieldErrors.excludedWeekdays}
          helperText={fieldErrors.excludedWeekdays}
          slotProps={{
            select: {
              multiple: true,
              renderValue: (selected) => (selected.length ? sortWeekdays(selected).join(', ') : 'None'),
              displayEmpty: true,
            },
            ...shrink,
          }}
        >
          {WEEKDAYS.map((day) => (
            <MenuItem key={day} value={day}>
              {day}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      <Group title="Holidays">
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField
            type="date"
            label="Holiday"
            size="small"
            sx={{ width: 200 }}
            value={holiday}
            onChange={(e) => setHoliday(e.target.value)}
            error={!!fieldErrors.excludedDates}
            helperText={fieldErrors.excludedDates}
            slotProps={{ ...shrink, htmlInput: { min: form.startDate || undefined, max: form.endDate || undefined } }}
          />
          <Button startIcon={<AddIcon />} onClick={addHoliday} disabled={!holiday}>
            Add day off
          </Button>
          {form.excludedDates.map((date) => (
            <Chip
              key={date}
              label={formatShortDate(date)}
              onDelete={() => change('excludedDates', form.excludedDates.filter((d) => d !== date))}
            />
          ))}
        </Stack>
      </Group>

      <Group title="Exam periods (each day)">
        {form.periods.map((period, index) => (
          <Stack key={index} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <TextField
              type="time"
              size="small"
              label={`Period ${index + 1} starts`}
              value={period.startTime}
              onChange={(e) => changeAt('periods', index, 'startTime', e.target.value)}
              slotProps={shrink}
            />
            <TextField
              type="time"
              size="small"
              label="Ends"
              value={period.endTime}
              onChange={(e) => changeAt('periods', index, 'endTime', e.target.value)}
              slotProps={shrink}
            />
            <Tooltip title="Remove this period">
              <span>
                <IconButton
                  aria-label={`Remove period ${index + 1}`}
                  onClick={() => change('periods', form.periods.filter((_, i) => i !== index))}
                  disabled={form.periods.length === 1}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        ))}
        {fieldErrors.periods && (
          <Typography variant="caption" color="error.main">
            {fieldErrors.periods}
          </Typography>
        )}
        <Box>
          <Button
            startIcon={<AddIcon />}
            onClick={() => change('periods', [...form.periods, nextPeriod(form.periods)])}
            disabled={form.periods.length >= MAX_PERIODS}
          >
            Add period
          </Button>
        </Box>
      </Group>

      <Group title={form.rooms.length ? `Rooms · ${plural(totalCapacity(form.rooms), 'seat', 'seats')} per period` : 'Rooms'}>
        {form.rooms.map((room, index) => (
          <Stack key={index} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <TextField
              size="small"
              label="Room"
              value={room.name}
              onChange={(e) => changeAt('rooms', index, 'name', e.target.value)}
              slotProps={{ htmlInput: { maxLength: 40, 'aria-label': `Room ${index + 1} name` } }}
            />
            <TextField
              size="small"
              type="number"
              label="Capacity"
              value={room.capacity}
              onChange={(e) => changeAt('rooms', index, 'capacity', e.target.value)}
              slotProps={{ htmlInput: { min: 1, step: 1, 'aria-label': `Room ${index + 1} capacity` } }}
              sx={{ maxWidth: 140 }}
            />
            <Tooltip title="Remove this room">
              <IconButton
                aria-label={`Remove room ${index + 1}`}
                onClick={() => change('rooms', form.rooms.filter((_, i) => i !== index))}
              >
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        ))}
        {fieldErrors.rooms && (
          <Typography variant="caption" color="error.main">
            {fieldErrors.rooms}
          </Typography>
        )}
        {form.rooms.length === 0 && (
          <TextField
            type="number"
            size="small"
            label="Seats per period"
            value={form.seatsPerPeriod}
            onChange={(e) => change('seatsPerPeriod', e.target.value)}
            error={!!fieldErrors.seatsPerPeriod}
            helperText={fieldErrors.seatsPerPeriod ?? 'Without rooms: leave empty for no seat limit.'}
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
            sx={{ maxWidth: 260 }}
          />
        )}
        <Box>
          <Button
            startIcon={<AddIcon />}
            onClick={() => change('rooms', [...form.rooms, { ...EMPTY_ROOM }])}
            disabled={form.rooms.length >= MAX_ROOMS}
          >
            Add room
          </Button>
        </Box>
      </Group>
    </FormDialog>
  );
}
