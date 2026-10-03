import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import { getMyPreferences, saveMyPreferences } from '../../api/preferences';
import { getErrorMessage } from '../../api/http';

// Same values as the server (server/src/config/constants.js)
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SLOT_TYPES = [
  { value: 'lecture', label: 'Lecture' },
  { value: 'tutorial', label: 'Tutorial' },
  { value: 'lab', label: 'Lab' },
];
const MAX_PREFERENCES = 20;
const NOTE_MAX = 500;

const TYPES = [
  { value: 'desiredDayOff', label: 'Desired day off' },
  { value: 'preferredDay', label: 'Preferred day' },
  { value: 'avoidedDay', label: 'Avoided day' },
  { value: 'preferredTimeRange', label: 'Preferred time range' },
  { value: 'avoidedTimeRange', label: 'Avoided time range' },
  { value: 'preferredGroup', label: 'Preferred group' },
];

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

function PreferenceRow({ row, index, count, disabled, hasError, onChange, onMove, onRemove }) {
  const set = (field) => (e) => onChange({ ...row, [field]: e.target.value });
  const setType = (e) => {
    const type = e.target.value;
    // day types need a day; time ranges may be "every day"
    const day = isDayType(type) && !row.day ? 'Thursday' : row.day;
    onChange({ ...row, type, day });
  };

  return (
    <Paper variant="outlined" sx={{ p: 1.5, borderColor: hasError ? 'error.main' : undefined }}>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={1.5}
        sx={{ alignItems: { md: 'center' } }}
      >
        <Chip
          label={`#${index + 1}`}
          color={index === 0 ? 'primary' : 'default'}
          sx={{ fontWeight: 700, minWidth: 48, alignSelf: { xs: 'flex-start', md: 'center' } }}
        />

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

        <Box sx={{ flexGrow: 1 }} />
        <Stack direction="row">
          <Tooltip title="Higher priority">
            <span>
              <IconButton
                size="small"
                aria-label="Higher priority"
                onClick={() => onMove(index, -1)}
                disabled={disabled || index === 0}
              >
                <ArrowUpwardIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Lower priority">
            <span>
              <IconButton
                size="small"
                aria-label="Lower priority"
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
      </Stack>
    </Paper>
  );
}

// REQ-057: an advising student submits or updates ranked scheduling preferences before the advising deadline.
export default function PreferencesPage() {
  const [info, setInfo] = useState(null);
  const [rows, setRows] = useState([]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState(null);
  const [saved, setSaved] = useState('');

  const apply = (data) => {
    setInfo(data);
    setRows((data.preferences?.items ?? []).map(toRow));
    setNote(data.preferences?.note ?? '');
  };

  useEffect(() => {
    let active = true;
    getMyPreferences()
      .then((data) => active && apply(data))
      .catch((err) => active && setLoadError(getErrorMessage(err)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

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
      setSaved(`Preferences saved (version ${data.preferences.revision})`);
    } catch (err) {
      setSaveError({ message: getErrorMessage(err), details: err.response?.data?.details ?? [] });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <Box sx={{ py: 8, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }
  if (loadError) return <Alert severity="warning">{loadError}</Alert>;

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
    <Stack spacing={2.5} sx={{ maxWidth: 1100 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{ alignItems: { sm: 'flex-start' }, justifyContent: 'space-between' }}
      >
        <Box>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            Scheduling preferences
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {info.term.season} {info.term.academicYear} ·{' '}
            {info.submitted
              ? `Last updated ${dayjs(info.preferences.updatedAt).format('D MMM YYYY, HH:mm')} (version ${info.preferences.revision})`
              : 'Not submitted yet'}
          </Typography>
        </Box>
        <Chip
          color={locked ? 'default' : 'success'}
          variant={locked ? 'outlined' : 'filled'}
          label={
            locked
              ? `Closed since ${deadline.format('D MMM YYYY')}`
              : `Open until ${deadline.format('D MMM YYYY, HH:mm')}`
          }
        />
      </Stack>

      <Alert severity="info">{info.disclaimer}</Alert>
      {locked && (
        <Alert severity="warning">
          The advising deadline has passed. Your preferences can no longer be changed.
        </Alert>
      )}

      <Box>
        <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
          Your preferences, by priority
        </Typography>
        <Typography variant="body2" color="text.secondary">
          #1 matters most. Use the arrows to change the order.
        </Typography>
      </Box>

      {rows.length === 0 && (
        <Paper variant="outlined" sx={{ p: 3, textAlign: 'center', color: 'text.secondary' }}>
          {locked
            ? 'No preferences were submitted.'
            : 'No preferences yet. Add your first one below.'}
        </Paper>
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

      <Box>
        <Button
          startIcon={<AddIcon />}
          onClick={add}
          disabled={locked || saving || rows.length >= MAX_PREFERENCES}
        >
          Add preference
        </Button>
        {rows.length >= MAX_PREFERENCES && (
          <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
            Maximum {MAX_PREFERENCES} preferences
          </Typography>
        )}
      </Box>

      <TextField
        label="Note to your advisor (optional)"
        multiline
        minRows={2}
        value={note}
        onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
        disabled={locked || saving}
        helperText={`${note.length}/${NOTE_MAX}`}
      />

      {saveError && (
        <Alert severity="error" onClose={() => setSaveError(null)}>
          {saveError.message}
          {saveError.details.length > 1 && (
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {saveError.details.map((d) => (
                <li key={`${d.path}-${d.message}`}>{d.message}</li>
              ))}
            </Box>
          )}
        </Alert>
      )}

      <Box>
        <Button variant="contained" size="large" onClick={handleSave} disabled={locked || saving}>
          {saving ? 'Saving…' : info.submitted ? 'Update preferences' : 'Submit preferences'}
        </Button>
      </Box>

      <Snackbar open={Boolean(saved)} autoHideDuration={3500} onClose={() => setSaved('')}>
        <Alert severity="success" onClose={() => setSaved('')} variant="filled">
          {saved}
        </Alert>
      </Snackbar>
    </Stack>
  );
}