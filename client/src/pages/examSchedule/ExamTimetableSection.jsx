import { useMemo, useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Tooltip } from '@mui/material';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import { getErrorMessage } from '../../api/http';
import { moveExam } from '../../api/examSchedules';
import { getFieldErrors } from '../../utils/formErrors';
import { DataTable, FilterBar, FormDialog, SectionCard, useNotify } from '../../ui';
import { TwoLines } from '../../components/StudentCells';
import {
  SCHEDULE_STATUS,
  dayValue,
  formatExamDate,
  formatShortDate,
  formatTimeRange,
  formatWeekday,
  matchesSearch,
  plural,
  roomsText,
  timetableRows,
  usableDays,
} from './examScheduleOptions';

const mono = (t) => ({ fontFamily: t.typography.fontFamilyMono });
// Groups the rows by day: a 2 px divider line above the first exam of every day except the first one.
const DAY_DIVIDER = {
  '& tbody tr:not(:first-of-type):has([data-day-start]) td': { borderTop: 2, borderTopColor: 'divider' },
};

// Moves one exam to another day or period, and pins it there if asked (pinned exams stay put when generating again).
function MoveExamDialog({ schedule, exam, onClose, onMoved }) {
  const notify = useNotify();
  const days = useMemo(() => usableDays(schedule.settings ?? {}), [schedule.settings]);
  const periods = schedule.settings?.periods ?? [];
  const [date, setDate] = useState(dayValue(exam.date));
  const [period, setPeriod] = useState(exam.period ?? 0);
  const [locked, setLocked] = useState(true); // a move made by hand stays put when the timetable is generated again
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  // keep the current day selectable even if the settings no longer include it
  const dayOptions = days.includes(date) || !date ? days : [date, ...days].sort();

  const save = async () => {
    setSaving(true);
    setError('');
    setFieldErrors({});
    try {
      const next = await moveExam(schedule.id, exam.id, { date, period: Number(period), locked });
      notify.success(`${exam.courseCode} moved to ${formatShortDate(date)}, ${formatTimeRange(periods[period]?.startTime, periods[period]?.endTime)}`);
      onMoved(next);
    } catch (err) {
      const errors = getFieldErrors(err);
      setFieldErrors(errors);
      const message = errors._general ?? getErrorMessage(err);
      setError(message);
      notify.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open
      title={`Move ${exam.courseCode}`}
      submitLabel="Save"
      loading={saving}
      error={error}
      onClose={onClose}
      onSubmit={save}
    >
      <Stack spacing={2.5}>
        <TextField
          select
          label="Date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          error={!!fieldErrors.date}
          helperText={fieldErrors.date ?? 'Only the exam days of the timetable are listed.'}
        >
          {dayOptions.map((day) => (
            <MenuItem key={day} value={day}>
              {formatShortDate(day)}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label="Period"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          error={!!fieldErrors.period}
          helperText={fieldErrors.period}
        >
          {periods.map((p, index) => (
            <MenuItem key={index} value={index}>
              {`Period ${index + 1}, ${formatTimeRange(p.startTime, p.endTime)}`}
            </MenuItem>
          ))}
        </TextField>
        <FormControlLabel
          control={<Checkbox checked={locked} onChange={(e) => setLocked(e.target.checked)} />}
          label="Pin here (stays here when you generate again)"
        />
      </Stack>
    </FormDialog>
  );
}

// The exams in date and period order. Rows of one day share the date cell (shown on the first row of the day).
export default function ExamTimetableSection({ schedule, search, onSearch, onChanged, canEdit = true }) {
  const [moving, setMoving] = useState(null);
  const published = schedule.status === SCHEDULE_STATUS.PUBLISHED;
  const rows = useMemo(
    () => timetableRows((schedule.exams ?? []).filter((exam) => matchesSearch(exam, search))),
    [schedule.exams, search],
  );
  const total = schedule.exams?.length ?? 0;

  const columns = [
    {
      key: 'date',
      header: 'Date',
      render: (row) =>
        row.firstOfDay ? (
          // data-day-start: the table draws a stronger line above the first exam of each day (see DAY_DIVIDER).
          <Box data-day-start>
            <TwoLines main={formatExamDate(row.date)} sub={formatWeekday(row.date)} />
          </Box>
        ) : null,
    },
    {
      key: 'time',
      header: 'Time',
      render: (row) => (
        <Box component="span" sx={[mono, { whiteSpace: 'nowrap' }]}>
          {formatTimeRange(row.startTime, row.endTime)}
        </Box>
      ),
    },
    {
      key: 'course',
      header: 'Course',
      render: (row) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <TwoLines main={row.courseCode} sub={row.courseName} />
          {row.locked && (
            <Tooltip title="Pinned: stays here when you generate again">
              <PushPinOutlinedIcon fontSize="small" color="action" aria-label="Pinned" />
            </Tooltip>
          )}
        </Stack>
      ),
    },
    { key: 'studentCount', header: 'Students', align: 'right', render: (row) => row.studentCount ?? 0 },
    {
      key: 'rooms',
      header: 'Rooms',
      render: (row) =>
        row.unseated > 0 ? (
          <TwoLines main={roomsText(row.rooms)} sub={`${plural(row.unseated, 'student', 'students')} without a seat`} />
        ) : (
          roomsText(row.rooms)
        ),
    },
    canEdit &&
      !published && {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <Button
          size="small"
          onClick={() => setMoving(row)}
          aria-label={`Move ${row.courseCode}`}
        >
          Move
        </Button>
      ),
    },
  ].filter(Boolean);

  return (
    <SectionCard
      icon={EventNoteOutlinedIcon}
      title="Timetable"
      description={`${plural(total, 'exam', 'exams')}.${canEdit && !published ? ' Use Move to change an exam’s day or period.' : ''}`}
    >
      <Stack spacing={2}>
        <FilterBar
          search={{ value: search, onChange: onSearch, placeholder: 'Search by course code or name' }}
          showReset={Boolean(search)}
          onReset={() => onSearch('')}
          count={search ? plural(rows.length, 'exam', 'exams') : undefined}
        />
        <Box sx={DAY_DIVIDER}>
          <DataTable
            dense
            flow
            columns={columns}
            rows={rows}
            getRowId={(row) => row.id}
            emptyTitle={search ? 'No exams match this search' : 'No exams in this timetable'}
            emptyDescription={
              search
                ? 'Try another course code or name, or clear the search.'
                : 'Generate the timetable again to place the exams.'
            }
          />
        </Box>
      </Stack>
      {moving && (
        <MoveExamDialog
          schedule={schedule}
          exam={moving}
          onClose={() => setMoving(null)}
          onMoved={(next) => {
            setMoving(null);
            onChanged(next);
          }}
        />
      )}
    </SectionCard>
  );
}
