import { useCallback, useEffect, useState } from 'react';
import dayjs from 'dayjs';
import {
  Box,
  Button,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import BeachAccessOutlinedIcon from '@mui/icons-material/BeachAccessOutlined';
import ThumbUpAltOutlinedIcon from '@mui/icons-material/ThumbUpAltOutlined';
import DoNotDisturbOnOutlinedIcon from '@mui/icons-material/DoNotDisturbOnOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import TimerOffOutlinedIcon from '@mui/icons-material/TimerOffOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import { getMyPreferences, saveMyPreferences } from '../../api/preferences';
import { getErrorMessage } from '../../api/http';
import {
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatusChip,
  useNotify,
} from '../../ui';
import CalendarViewWeekOutlinedIcon from '@mui/icons-material/CalendarViewWeekOutlined';
import FormatListNumberedOutlinedIcon from '@mui/icons-material/FormatListNumberedOutlined';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono, fontWeight: 600 });

// Same values as the server (server/src/config/constants.js)
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SLOT_TYPES = [
  { value: 'lecture', label: 'Lecture' },
  { value: 'tutorial', label: 'Tutorial' },
  { value: 'lab', label: 'Lab' },
];
const MAX_PREFERENCES = 20;
const NOTE_MAX = 500;

// Each preference type: its label, icon and the theme colour that shows whether it asks for or against something.
const TYPES = [
  {
    value: 'desiredDayOff',
    label: 'Desired day off',
    icon: BeachAccessOutlinedIcon,
    tone: 'primary',
  },
  { value: 'preferredDay', label: 'Preferred day', icon: ThumbUpAltOutlinedIcon, tone: 'success' },
  { value: 'avoidedDay', label: 'Avoided day', icon: DoNotDisturbOnOutlinedIcon, tone: 'warning' },
  {
    value: 'preferredTimeRange',
    label: 'Preferred time range',
    icon: ScheduleOutlinedIcon,
    tone: 'success',
  },
  {
    value: 'avoidedTimeRange',
    label: 'Avoided time range',
    icon: TimerOffOutlinedIcon,
    tone: 'warning',
  },
  { value: 'preferredGroup', label: 'Preferred group', icon: GroupsOutlinedIcon, tone: 'info' },
];
const typeInfo = (type) => TYPES.find((t) => t.value === type) ?? TYPES[0];

const isDayType = (type) => ['desiredDayOff', 'preferredDay', 'avoidedDay'].includes(type);
const isRangeType = (type) => ['preferredTimeRange', 'avoidedTimeRange'].includes(type);

// Every row on screen needs a stable key so React keeps the right inputs when rows move.
let nextKey = 1;
const newRow = (type = 'desiredDayOff') => ({
  key: nextKey++,
  type,
  day: isRangeType(type) ? '' : 'Thursday',
  startTime: '08:15',
  endTime: '09:45',
  groupNumber: 1,
  courseCode: '',
  slotType: '',
});

// Saved preference (from the server) -> editable row
const toRow = (item) => ({
  ...newRow(item.type),
  ...item,
  day: item.day ?? '',
  courseCode: item.courseCode ?? '',
  slotType: item.slotType?.toLowerCase() ?? '',
});

// Editable row -> request item. The order of the list is the priority (#1 first).
function toItem(row) {
  if (isDayType(row.type)) return { type: row.type, day: row.day };
  if (isRangeType(row.type)) {
    return {
      type: row.type,
      startTime: row.startTime,
      endTime: row.endTime,
      ...(row.day ? { day: row.day } : {}),
    };
  }
  return {
    type: row.type,
    groupNumber: Number(row.groupNumber),
    ...(row.courseCode.trim() ? { courseCode: row.courseCode.trim().toUpperCase() } : {}),
    ...(row.slotType ? { slotType: row.slotType } : {}),
  };
}

// ---------------------------------------------------------------------------
// One ranked preference
// ---------------------------------------------------------------------------
function PreferenceRow({ row, index, count, disabled, hasError, onChange, onMove, onRemove }) {
  const info = typeInfo(row.type);
  const Icon = info.icon;
  const set = (field) => (e) => onChange({ ...row, [field]: e.target.value });
  const setType = (e) => {
    const type = e.target.value;
    // day types need a day; time ranges may be "every day"
    const day = isDayType(type) && !row.day ? 'Thursday' : row.day;
    onChange({ ...row, type, day });
  };

  return (
    <Box
      sx={(theme) => ({
        display: 'grid',
        gridTemplateColumns: { xs: '40px 1fr', md: '40px 1fr auto' },
        gap: 1.5,
        alignItems: 'center',
        p: 1.5,
        borderRadius: 2,
        border: 1,
        borderColor: hasError ? 'error.main' : 'divider',
        bgcolor: hasError ? alpha(theme.palette.error.main, 0.06) : 'background.paper',
        transition: theme.transitions.create(['border-color', 'background-color']),
      })}
    >
      {/* Rank and type icon */}
      <Box
        sx={(theme) => ({
          width: 40,
          height: 40,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          position: 'relative',
          color: `${info.tone}.main`,
          bgcolor: alpha(theme.palette[info.tone].main, theme.palette.mode === 'dark' ? 0.2 : 0.12),
        })}
      >
        <Icon fontSize="small" />
        <Box
          component="span"
          sx={{
            position: 'absolute',
            top: -6,
            right: -6,
            minWidth: 20,
            height: 20,
            px: 0.5,
            borderRadius: 10,
            fontSize: 11,
            fontWeight: 700,
            lineHeight: '20px',
            textAlign: 'center',
            color: 'primary.contrastText',
            bgcolor: index === 0 ? 'primary.main' : 'text.secondary',
            fontVariantNumeric: 'tabular-nums',
          }}
          aria-label={`Priority ${index + 1}`}
        >
          {index + 1}
        </Box>
      </Box>

      {/* Fields */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ flexWrap: 'wrap', rowGap: 1.5 }}
      >
        <TextField
          select
          size="small"
          label="Type"
          value={row.type}
          onChange={setType}
          disabled={disabled}
          sx={{ minWidth: 200 }}
        >
          {TYPES.map((t) => (
            <MenuItem key={t.value} value={t.value}>
              {t.label}
            </MenuItem>
          ))}
        </TextField>

        {isDayType(row.type) && (
          <TextField
            select
            size="small"
            label="Day"
            value={row.day}
            onChange={set('day')}
            disabled={disabled}
            sx={{ minWidth: 150 }}
          >
            {DAYS.map((d) => (
              <MenuItem key={d} value={d}>
                {d}
              </MenuItem>
            ))}
          </TextField>
        )}

        {isRangeType(row.type) && (
          <>
            <TextField
              size="small"
              type="time"
              label="From"
              value={row.startTime}
              onChange={set('startTime')}
              disabled={disabled}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ width: 130 }}
            />
            <TextField
              size="small"
              type="time"
              label="To"
              value={row.endTime}
              onChange={set('endTime')}
              disabled={disabled}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ width: 130 }}
            />
            <TextField
              select
              size="small"
              label="Day"
              value={row.day}
              onChange={set('day')}
              disabled={disabled}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
              sx={{ minWidth: 150 }}
            >
              <MenuItem value="">Every day</MenuItem>
              {DAYS.map((d) => (
                <MenuItem key={d} value={d}>
                  {d}
                </MenuItem>
              ))}
            </TextField>
          </>
        )}

        {row.type === 'preferredGroup' && (
          <>
            <TextField
              size="small"
              type="number"
              label="Group number"
              value={row.groupNumber}
              onChange={set('groupNumber')}
              disabled={disabled}
              slotProps={{ htmlInput: { min: 1 } }}
              sx={{ width: 130 }}
            />
            <TextField
              size="small"
              label="Course code (optional)"
              placeholder="CSEN 301"
              value={row.courseCode}
              onChange={set('courseCode')}
              disabled={disabled}
              sx={{ width: 190 }}
            />
            <TextField
              select
              size="small"
              label="Component"
              value={row.slotType}
              onChange={set('slotType')}
              disabled={disabled}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
              sx={{ minWidth: 140 }}
            >
              <MenuItem value="">Any</MenuItem>
              {SLOT_TYPES.map((c) => (
                <MenuItem key={c.value} value={c.value}>
                  {c.label}
                </MenuItem>
              ))}
            </TextField>
          </>
        )}
      </Stack>

      {/* Reorder and remove */}
      <Stack
        direction="row"
        sx={{ gridColumn: { xs: '2', md: 'auto' }, justifySelf: { xs: 'start', md: 'end' } }}
      >
        <Tooltip title="Move up">
          <span>
            <IconButton
              size="small"
              aria-label="Move up"
              onClick={() => onMove(index, -1)}
              disabled={disabled || index === 0}
            >
              <ArrowUpwardIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Move down">
          <span>
            <IconButton
              size="small"
              aria-label="Move down"
              onClick={() => onMove(index, 1)}
              disabled={disabled || index === count - 1}
            >
              <ArrowDownwardIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Remove">
          <span>
            <IconButton
              size="small"
              color="error"
              aria-label="Remove"
              onClick={() => onRemove(index)}
              disabled={disabled}
            >
              <DeleteOutlinedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Live preview: how the ranked preferences shape the week
// ---------------------------------------------------------------------------
const DAY_RULES = {
  desiredDayOff: { label: 'Day off', tone: 'primary' },
  preferredDay: { label: 'Preferred', tone: 'success' },
  avoidedDay: { label: 'Avoid', tone: 'warning' },
};

function WeekPreview({ rows }) {
  // the highest-ranked rule wins for each day
  const byDay = new Map();
  rows.forEach((row, index) => {
    if (isDayType(row.type) && row.day && !byDay.has(row.day)) {
      byDay.set(row.day, { ...DAY_RULES[row.type], rank: index + 1 });
    }
  });
  const ranges = rows
    .map((row, index) => ({ row, rank: index + 1 }))
    .filter(({ row }) => isRangeType(row.type));
  const groups = rows
    .map((row, index) => ({ row, rank: index + 1 }))
    .filter(({ row }) => row.type === 'preferredGroup');

  return (
    <SectionCard icon={CalendarViewWeekOutlinedIcon}
      title="Your week, as you asked for it"
      description="Updates as you edit. Your advisor sees the same priorities."
    >
      <Stack spacing={0.75}>
        {DAYS.map((day) => {
          const rule = byDay.get(day);
          return (
            <Box
              key={day}
              sx={(theme) => ({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                px: 1.5,
                py: 1,
                borderRadius: 1.5,
                border: 1,
                borderColor: rule ? alpha(theme.palette[rule.tone].main, 0.5) : 'divider',
                bgcolor: rule
                  ? alpha(
                      theme.palette[rule.tone].main,
                      theme.palette.mode === 'dark' ? 0.18 : 0.08,
                    )
                  : 'transparent',
                ...(rule?.tone === 'primary' && {
                  backgroundImage: `repeating-linear-gradient(135deg, transparent 0 6px, ${alpha(
                    theme.palette.primary.main,
                    0.1,
                  )} 6px 12px)`,
                }),
              })}
            >
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {day}
              </Typography>
              {rule ? (
                <Typography
                  variant="caption"
                  sx={(t) => ({ ...mono(t), color: `${rule.tone}.main` })}
                >
                  {String(rule.rank).padStart(2, '0')} {rule.label}
                </Typography>
              ) : (
                <Typography variant="caption" color="textDisabled">
                  No preference
                </Typography>
              )}
            </Box>
          );
        })}
      </Stack>

      {(ranges.length > 0 || groups.length > 0) && (
        <Stack spacing={0.5} sx={{ mt: 2 }}>
          {ranges.map(({ row, rank }) => (
            <Typography key={row.key} variant="body2" color="textSecondary">
              <Box component="span" sx={(t) => ({ ...mono(t), color: 'text.primary' })}>
                {String(rank).padStart(2, '0')}
              </Box>{' '}
              {row.type === 'avoidedTimeRange' ? 'Avoid' : 'Prefer'} {row.startTime}–{row.endTime}{' '}
              {row.day ? `on ${row.day}` : 'every day'}
            </Typography>
          ))}
          {groups.map(({ row, rank }) => (
            <Typography key={row.key} variant="body2" color="textSecondary">
              <Box component="span" sx={(t) => ({ ...mono(t), color: 'text.primary' })}>
                {String(rank).padStart(2, '0')}
              </Box>{' '}
              Group {row.groupNumber}
              {row.courseCode.trim() ? ` for ${row.courseCode.trim().toUpperCase()}` : ''}
              {row.slotType ? ` (${row.slotType})` : ''}
            </Typography>
          ))}
        </Stack>
      )}
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------
// Deadline: shown as a status chip beside the title
// ---------------------------------------------------------------------------
function deadlineText(locked, deadline) {
  if (locked) return `Closed on ${deadline.format('D MMM YYYY')}`;
  const daysLeft = Math.max(0, deadline.diff(dayjs(), 'day'));
  const left = daysLeft === 0 ? 'last day' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
  return `Open until ${deadline.format('D MMM, HH:mm')} · ${left}`;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

// REQ-057: an advising student submits or updates ranked scheduling preferences before the advising deadline.
export default function PreferencesPage() {
  const notify = useNotify();
  const [info, setInfo] = useState(null);
  const [rows, setRows] = useState([]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState(null);

  const apply = (data) => {
    setInfo(data);
    setRows((data.preferences?.items ?? []).map(toRow));
    setNote(data.preferences?.note ?? '');
  };

  const load = useCallback(
    (isActive = () => true) =>
      getMyPreferences()
        .then((data) => isActive() && apply(data))
        .catch((err) => isActive() && setLoadError(getErrorMessage(err)))
        .finally(() => isActive() && setLoading(false)),
    [],
  );
  const retry = () => {
    setLoading(true);
    setLoadError('');
    load();
  };

  useEffect(() => {
    let active = true;
    load(() => active);
    return () => {
      active = false;
    };
  }, [load]);

  const update = (index, row) => setRows((prev) => prev.map((r, i) => (i === index ? row : r)));
  const move = (index, delta) =>
    setRows((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item);
      return next;
    });
  const remove = (index) => setRows((prev) => prev.filter((_, i) => i !== index));
  const add = () => setRows((prev) => [...prev, newRow()]);

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      const data = await saveMyPreferences({ items: rows.map(toItem), note });
      apply(data);
      notify.success(`Preferences saved (version ${data.preferences.revision}).`);
    } catch (err) {
      setSaveError({ message: getErrorMessage(err), details: err.response?.data?.details ?? [] });
      notify.error('Could not save your preferences. Check the highlighted rows.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <PageContainer maxWidth="xl">
        <LoadingState header={{ meta: 1 }} sections={['alert', 'split']} />
      </PageContainer>
    );
  }
  if (loadError) {
    return (
      <PageContainer>
        <PageHeader title="Scheduling preferences" />
        <ErrorState title="Could not load your preferences" message={loadError} onRetry={retry} />
      </PageContainer>
    );
  }

  const locked = !info.isOpen;
  const deadline = dayjs(info.term.advisingDeadline);
  // rows the server complained about, from details like { path: 'items.2' }
  const rowsWithErrors = new Set(
    (saveError?.details ?? [])
      .map((d) => /^items\.(\d+)/.exec(d.path)?.[1])
      .filter(Boolean)
      .map(Number),
  );

  return (
    <PageContainer maxWidth="xl">
      <PageHeader
        title="Scheduling preferences"
        description={`Tell your advisor how you would like your ${info.term.season} ${info.term.academicYear} week to look. ${
          info.submitted
            ? `Last saved ${dayjs(info.preferences.updatedAt).format('D MMM YYYY, HH:mm')} (version ${info.preferences.revision}).`
            : 'You have not submitted any preferences yet.'
        }`}
        meta={
          <StatusChip status={locked ? 'closed' : 'open'} label={deadlineText(locked, deadline)} />
        }
      />

      <InlineAlert severity="info">{info.disclaimer}</InlineAlert>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 340px' },
          gap: 3,
          alignItems: 'start',
        }}
      >
        {/* Ranked list */}
        <SectionCard icon={FormatListNumberedOutlinedIcon}
          title="Ranked preferences"
          description="Number 1 matters most. Use the arrows to change the order."
        >
          <Stack spacing={1.5}>
            {rows.length === 0 && (
              <EmptyState
                title={
                  locked ? 'No preferences were submitted' : 'Start with what matters most to you'
                }
                description={
                  locked
                    ? undefined
                    : 'For example a day off, a time to avoid, or the tutorial group you want.'
                }
              />
            )}

            {rows.map((row, index) => (
              <PreferenceRow
                key={row.key}
                row={row}
                index={index}
                count={rows.length}
                disabled={locked || saving}
                hasError={rowsWithErrors.has(index)}
                onChange={(r) => update(index, r)}
                onMove={move}
                onRemove={remove}
              />
            ))}

            {!locked && (
              <Button
                variant="outlined"
                startIcon={<AddIcon />}
                onClick={add}
                disabled={saving || rows.length >= MAX_PREFERENCES}
                sx={{ borderStyle: 'dashed', py: 1.25 }}
              >
                {rows.length >= MAX_PREFERENCES
                  ? `Maximum ${MAX_PREFERENCES} preferences`
                  : 'Add preference'}
              </Button>
            )}
          </Stack>
        </SectionCard>

        {/* Preview, note and submit */}
        <Stack spacing={2} sx={{ position: { lg: 'sticky' }, top: { lg: 88 } }}>
          <WeekPreview rows={rows} />

          <TextField
            label="Note to your advisor (optional)"
            multiline
            minRows={3}
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
            disabled={locked || saving}
            helperText={`${note.length}/${NOTE_MAX}`}
          />

          {saveError && (
            <InlineAlert severity="error" onClose={() => setSaveError(null)}>
              {saveError.message}
              {saveError.details.length > 1 && (
                <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                  {saveError.details.map((d) => (
                    <li key={`${d.path}-${d.message}`}>{d.message}</li>
                  ))}
                </Box>
              )}
            </InlineAlert>
          )}

          <Button
            variant="contained"
            size="large"
            onClick={handleSave}
            disabled={locked}
            loading={saving}
            fullWidth
          >
            {info.submitted ? 'Update preferences' : 'Submit preferences'}
          </Button>
        </Stack>
      </Box>
    </PageContainer>
  );
}
