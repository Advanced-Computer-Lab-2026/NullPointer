import { useEffect, useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import WeeklyCalendar from './WeeklyCalendar';
import { getStudentSchedule } from '../api/schedules';
import { getErrorMessage } from '../api/http';
import useAuth from '../hooks/useAuth';
import { ROLES } from '../utils/constants';
import { SCHEDULE_STATUSES, coursesFromDays } from '../utils/scheduleConstants';
import { EmptyState, InlineAlert, LoadingState, StatusChip } from '../ui';

// REQ-031 for staff: one student's weekly schedule (draft, review-ready or processed), with its status, group and the
// registered courses with their credit hours. Used by the Student schedules page and the Schedule tab of the student
// hub (UI revamp). Administrators see it read-only. `studentId` is the student code, for example 64-10001.
export default function StudentScheduleView({ studentId }) {
  const { user } = useAuth();
  const [result, setResult] = useState({ key: null, schedule: null, error: '' });

  useEffect(() => {
    if (!studentId) return undefined;
    let active = true;
    getStudentSchedule(studentId)
      .then((schedule) => active && setResult({ key: studentId, schedule, error: '' }))
      .catch(
        (err) =>
          active && setResult({ key: studentId, schedule: null, error: getErrorMessage(err) }),
      );
    return () => {
      active = false;
    };
  }, [studentId]);

  if (!studentId) return null;
  if (result.key !== studentId)
    return (
      <LoadingState
        header={false}
        sections={[
          { kind: 'text', rows: 1, title: false },
          { kind: 'timetable', title: false },
        ]}
      />
    );
  if (result.error) {
    return (
      <EmptyState
        icon={EventNoteOutlinedIcon}
        title="No schedule to show"
        description={result.error}
      />
    );
  }

  const { schedule } = result;
  const registered = coursesFromDays(schedule.days);
  const status = SCHEDULE_STATUSES[schedule.status];
  return (
    <Stack spacing={2.5}>
      <Stack
        direction="row"
        useFlexGap
        spacing={1}
        sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}
      >
        <StatusChip status={schedule.status} label={status?.label} />
        {schedule.groupNumber && (
          <Chip size="small" variant="outlined" label={`Group ${schedule.groupNumber}`} />
        )}
        <Chip
          size="small"
          variant="outlined"
          label={`${registered.totalCreditHours} credit hours`}
        />
        {schedule.term && (
          <Chip
            size="small"
            variant="outlined"
            label={`${schedule.term.season} ${schedule.term.academicYear}`}
          />
        )}
        {status?.staff && (
          <Typography variant="body2" color="text.secondary">
            {status.staff}
          </Typography>
        )}
      </Stack>
      {user.role === ROLES.ADMINISTRATOR && (
        <InlineAlert severity="info">You are viewing this schedule read-only.</InlineAlert>
      )}
      <WeeklyCalendar days={schedule.days} />
      <Box component="section" aria-label="Registered courses">
        <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Typography
            component="h3"
            sx={{
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'text.secondary',
              mr: 0.5,
            }}
          >
            Registered courses · {registered.totalCreditHours} credit hours
          </Typography>
          {registered.courses.map((course) => (
            <Chip
              key={course.offeringId ?? course.code}
              variant="outlined"
              label={`${course.code} · ${course.creditHours ?? '-'} CH`}
            />
          ))}
        </Stack>
      </Box>
    </Stack>
  );
}
