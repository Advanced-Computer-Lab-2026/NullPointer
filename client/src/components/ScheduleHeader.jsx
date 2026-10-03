import dayjs from 'dayjs';
import { Box, Chip, Stack, Typography } from '@mui/material';
import { STATUS_COLORS } from '../utils/scheduleConstants';

// REQ-031: who the schedule belongs to, its term, group and status, and a short summary of the week.
// `actions` (optional) is shown on the right, for example the PDF buttons.
export default function ScheduleHeader({ schedule, title, actions }) {
  const { student, term, summary } = schedule;
  return (
    <Stack spacing={2} sx={{ mb: 2 }}>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-start' } }}
      >
        <Box>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {student.fullName} ({student.studentId}) · {student.major ?? '-'} · Semester{' '}
            {student.currentSemester ?? '-'}
          </Typography>
        </Box>
        {actions}
      </Stack>

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Chip label={schedule.status} color={STATUS_COLORS[schedule.status] ?? 'default'} />
        {term && <Chip label={`${term.season} ${term.academicYear}`} variant="outlined" />}
        <Chip
          label={schedule.groupNumber ? `Group ${schedule.groupNumber}` : 'Advising schedule'}
          variant="outlined"
        />
        <Chip label={`${summary.totalCourses} courses`} variant="outlined" />
        <Chip label={`${summary.totalSessions} sessions / week`} variant="outlined" />
        <Chip
          label={`Days off: ${schedule.daysOff.length ? schedule.daysOff.join(', ') : 'none'}`}
          variant="outlined"
        />
        {summary.hasClashes && <Chip label="Timetable clash" color="error" />}
      </Stack>

      {schedule.updatedAt && (
        <Typography variant="caption" color="text.secondary">
          Last updated {dayjs(schedule.updatedAt).format('D MMM YYYY, HH:mm')}. Friday is the
          weekend.
        </Typography>
      )}
    </Stack>
  );
}