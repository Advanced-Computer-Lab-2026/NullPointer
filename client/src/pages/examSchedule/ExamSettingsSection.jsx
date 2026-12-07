import { useState } from 'react';
import { Box, Button, Chip, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import { getErrorMessage } from '../../api/http';
import { generateExamSchedule } from '../../api/examSchedules';
import { getFieldErrors } from '../../utils/formErrors';
import { ConfirmDialog, InlineAlert, SectionCard, useNotify } from '../../ui';
import {
  MAX_PERIODS,
  SCHEDULE_STATUS,
  WEEKDAYS,
  buildGeneratePayload,
  formatShortDate,
  initialForm,
  nextPeriod,
  plural,
  sortWeekdays,
  validateSettings,
} from './examScheduleOptions';

const shrink = { inputLabel: { shrink: true } };

// The settings of the exam window and the "Generate timetable" button. Mounted with a key per saved timetable, so
// the form starts from the saved settings (or the term's defaults) each time the timetable changes.
export default function ExamSettingsSection({ termId, schedule, defaults, onGenerated }) {
  const notify = useNotify();
  const [form, setForm] = useState(() => initialForm(schedule, defaults));
  const [holiday, setHoliday] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const published = schedule?.status === SCHEDULE_STATUS.PUBLISHED;
  const hasDraft = schedule?.status === SCHEDULE_STATUS.DRAFT;

  const change = (field, value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setFieldErrors((e) => ({ ...e, [field]: undefined }));
  };
  const changePeriod = (index, field, value) =>
    change(
      'periods',
      form.periods.map((p, i) => (i === index ? { ...p, [field]: value } : p)),
    );
  const addHoliday = () => {
    if (!holiday) return;
    if (!form.excludedDates.includes(holiday)) change('excludedDates', [...form.excludedDates, holiday].sort());
    setHoliday('');
  };

  const generate = async () => {
    setSaving(true);
    setFormError('');
    setFieldErrors({});
    try {
      const next = await generateExamSchedule(buildGeneratePayload(termId, form));
      setConfirmOpen(false);
      const clashes = next?.summary?.clashes ?? 0;
      notify.success(
        clashes
          ? `Timetable generated with ${plural(clashes, 'clash', 'clashes')}. Check the conflicts below.`
          : 'Timetable generated with no clashes',
      );
      onGenerated(next);
    } catch (err) {
      setConfirmOpen(false);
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

  const submit = (event) => {
    event.preventDefault();
    const errors = validateSettings(form);
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      setFormError('Check the highlighted fields.');
      return;
    }
    if (hasDraft) setConfirmOpen(true);
    else generate();
  };

  return (
    <SectionCard
      icon={TuneOutlinedIcon}
      title="Settings"
      description="The exam days and periods the timetable can use."
    >
      <form onSubmit={submit} noValidate aria-label="Exam settings">
        <Stack spacing={2.5}>
          {published && (
            <InlineAlert severity="info">Unpublish the timetable to change it.</InlineAlert>
          )}
          {formError && <InlineAlert severity="error">{formError}</InlineAlert>}
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' } }}>
            <TextField
              type="date"
              label="Start date"
              required
              value={form.startDate}
              onChange={(e) => change('startDate', e.target.value)}
              disabled={published}
              error={!!fieldErrors.startDate}
              helperText={fieldErrors.startDate ?? 'The first day exams can be on.'}
              slotProps={{ ...shrink, htmlInput: { max: form.endDate || undefined } }}
            />
            <TextField
              type="date"
              label="End date"
              required
              value={form.endDate}
              onChange={(e) => change('endDate', e.target.value)}
              disabled={published}
              error={!!fieldErrors.endDate}
              helperText={fieldErrors.endDate ?? 'The last day exams can be on.'}
              slotProps={{ ...shrink, htmlInput: { min: form.startDate || undefined } }}
            />
            <TextField
              select
              label="Days off"
              value={form.excludedWeekdays}
              onChange={(e) => change('excludedWeekdays', e.target.value)}
              disabled={published}
              error={!!fieldErrors.excludedWeekdays}
              helperText={fieldErrors.excludedWeekdays ?? 'Weekdays with no exams.'}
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

          <Stack spacing={1}>
            <Typography variant="subtitle2" component="h3">
              Extra days off
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
              <TextField
                type="date"
                label="Holiday"
                size="small"
                sx={{ flex: 1, minWidth: 0, maxWidth: { sm: 320 } }}
                value={holiday}
                onChange={(e) => setHoliday(e.target.value)}
                disabled={published}
                error={!!fieldErrors.excludedDates}
                helperText={fieldErrors.excludedDates ?? 'Public holidays or other days with no exams.'}
                slotProps={{
                  ...shrink,
                  htmlInput: { min: form.startDate || undefined, max: form.endDate || undefined },
                }}
              />
              <Button
                variant="outlined"
                startIcon={<AddIcon />}
                onClick={addHoliday}
                disabled={published || !holiday}
                sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
              >
                Add day off
              </Button>
            </Stack>
            {form.excludedDates.length > 0 ? (
              <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
                {form.excludedDates.map((date) => (
                  <Chip
                    key={date}
                    label={formatShortDate(date)}
                    onDelete={published ? undefined : () => change('excludedDates', form.excludedDates.filter((d) => d !== date))}
                  />
                ))}
              </Stack>
            ) : (
              <Typography variant="body2" color="text.secondary">
                No extra days off.
              </Typography>
            )}
          </Stack>

          <Stack spacing={1}>
            <Typography variant="subtitle2" component="h3">
              Exam periods
            </Typography>
            {form.periods.map((period, index) => (
              // A grid: on phones the label takes its own line, so the two time fields keep their full width.
              <Box
                key={index}
                sx={{
                  display: 'grid',
                  alignItems: 'center',
                  columnGap: 1.5,
                  rowGap: 1,
                  gridTemplateColumns: {
                    xs: 'minmax(0, 1fr) minmax(0, 1fr) auto',
                    sm: '72px minmax(0, 1fr) minmax(0, 1fr) auto',
                  },
                }}
              >
                <Typography variant="body2" color="text.secondary" sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' } }}>
                  Period {index + 1}
                </Typography>
                <TextField
                  type="time"
                  size="small"
                  label="Starts"
                  value={period.startTime}
                  onChange={(e) => changePeriod(index, 'startTime', e.target.value)}
                  disabled={published}
                  slotProps={shrink}
                />
                <TextField
                  type="time"
                  size="small"
                  label="Ends"
                  value={period.endTime}
                  onChange={(e) => changePeriod(index, 'endTime', e.target.value)}
                  disabled={published}
                  slotProps={shrink}
                />
                <Tooltip title="Remove this period">
                  <span>
                    <IconButton
                      aria-label={`Remove period ${index + 1}`}
                      onClick={() => change('periods', form.periods.filter((_, i) => i !== index))}
                      disabled={published || form.periods.length === 1}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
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
                disabled={published || form.periods.length >= MAX_PERIODS}
              >
                Add period
              </Button>
            </Box>
          </Stack>

          <TextField
            type="number"
            label="Seats per period"
            value={form.seatsPerPeriod}
            onChange={(e) => change('seatsPerPeriod', e.target.value)}
            disabled={published}
            error={!!fieldErrors.seatsPerPeriod}
            helperText={fieldErrors.seatsPerPeriod ?? 'Optional. Leave it empty for no limit.'}
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
            sx={{ maxWidth: 260 }}
          />

          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Button
              type="submit"
              variant="contained"
              startIcon={<AutoFixHighOutlinedIcon />}
              loading={saving && !confirmOpen}
              disabled={published || saving}
            >
              {schedule ? 'Generate again' : 'Generate timetable'}
            </Button>
          </Stack>
        </Stack>
      </form>
      <ConfirmDialog
        open={confirmOpen}
        title="Generate the timetable again?"
        description="This replaces the current draft. Exams you pinned stay where they are."
        confirmLabel="Generate again"
        loading={saving}
        onClose={() => setConfirmOpen(false)}
        onConfirm={generate}
      />
    </SectionCard>
  );
}
