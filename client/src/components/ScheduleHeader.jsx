import dayjs from 'dayjs';
import { Box, Paper, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import PageHeader from './PageHeader';
import { SCHEDULE_STEPS, TIME_SLOTS, slotTone, weeklyHours } from '../utils/scheduleConstants';

const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const slotIndexOf = (s) =>
  TIME_SLOTS.findIndex((slot) => overlaps(slot, { start: s.startTime, end: s.endTime }));

// Where the schedule is in the workflow: Draft -> Ready for review -> Processed
function StatusTracker({ status, audience }) {
  const current = SCHEDULE_STEPS.findIndex((s) => s.status === status);
  return (
    <Box>
      <Stack
        component="ol"
        direction="row"
        sx={{ listStyle: 'none', m: 0, p: 0, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}
      >
        {SCHEDULE_STEPS.map((step, i) => {
          const done = i < current || (i === current && step.status === 'Processed');
          const active = i === current;
          return (
            <Stack
              component="li"
              key={step.status}
              direction="row"
              sx={{ alignItems: 'center' }}
              aria-current={active ? 'step' : undefined}
            >
              {i > 0 && (
                <Box
                  sx={{
                    width: { xs: 16, sm: 32 },
                    height: 2,
                    mx: 1,
                    borderRadius: 1,
                    bgcolor: i <= current ? 'primary.main' : 'divider',
                  }}
                />
              )}
              <Box
                sx={(theme) => ({
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 12,
                  fontWeight: 700,
                  color: done || active ? 'primary.contrastText' : 'text.secondary',
                  bgcolor: done || active ? 'primary.main' : 'transparent',
                  border: done || active ? 0 : 1,
                  borderColor: 'divider',
                  boxShadow: active
                    ? `0 0 0 4px ${alpha(theme.palette.primary.main, 0.18)}`
                    : 'none',
                })}
              >
                {done ? <CheckIcon sx={{ fontSize: 16 }} /> : i + 1}
              </Box>
              <Typography
                variant="body2"
                sx={{
                  ml: 1,
                  fontWeight: active ? 700 : 500,
                  color: active ? 'text.primary' : 'text.secondary',
                }}
              >
                {step.label}
              </Typography>
            </Stack>
          );
        })}
      </Stack>
      {current >= 0 && (
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
          {SCHEDULE_STEPS[current][audience]}
        </Typography>
      )}
    </Box>
  );
}

// Saturday–Thursday at a glance: one small block per teaching slot, coloured by what is taught there.
function WeekAtAGlance({ days }) {
  return (
    <Box
      sx={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(44px, 1fr))', gap: 1 }}
      aria-label="Week at a glance"
    >
      {days.map(({ day, isDayOff, sessions }) => {
        const bySlot = TIME_SLOTS.map(
          (_, i) => sessions.find((s) => slotIndexOf(s) === i)?.type ?? null,
        );
        return (
          <Box key={day} sx={{ textAlign: 'center' }}>
            <Typography variant="caption" sx={{ fontWeight: 700, display: 'block' }}>
              {day.slice(0, 3)}
            </Typography>
            <Stack spacing={0.5} sx={{ my: 0.75 }}>
              {bySlot.map((type, i) => (
                <Box
                  key={TIME_SLOTS[i].label}
                  sx={(theme) => ({
                    height: 10,
                    borderRadius: 0.75,
                    bgcolor: type ? slotTone(theme, type).main : 'transparent',
                    border: type ? 0 : 1,
                    borderColor: 'divider',
                    ...(isDayOff && {
                      borderStyle: 'dashed',
                    }),
                  })}
                />
              ))}
            </Stack>
            <Typography
              variant="caption"
              color={isDayOff ? 'textSecondary' : 'textPrimary'}
              sx={{ fontWeight: isDayOff ? 500 : 600 }}
            >
              {isDayOff ? 'Off' : sessions.length}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

function Fact({ label, value }) {
  return (
    <Box>
      <Typography variant="caption" color="textSecondary" sx={{ display: 'block' }}>
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  );
}

/**
 * REQ-031: the top of a schedule page: who it belongs to, the term, where it is in the workflow,
 * the week at a glance and its numbers. `actions` (optional) is shown on the right, for example the PDF buttons.
 * `creditHours` (optional) is the total from the registered courses. `audience` is 'student' or 'staff'.
 */
export default function ScheduleHeader({
  schedule,
  title,
  actions,
  creditHours,
  audience = 'student',
}) {
  const { student, term, summary, days } = schedule;
  const group = schedule.groupNumber ? `Group ${schedule.groupNumber}` : 'Advising schedule';

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title={title}
        description={`${student.fullName} (${student.studentId}), ${student.major ?? 'no major'} semester ${
          student.currentSemester ?? '-'
        }. ${term ? `${term.season} ${term.academicYear}, ` : ''}${group.toLowerCase()}.`}
        actions={actions}
        headingComponent={audience === 'staff' ? 'h2' : 'h1'}
      />

      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
        <Box sx={{ px: { xs: 2, sm: 3 }, py: 2.25, borderBottom: 1, borderColor: 'divider' }}>
          <StatusTracker status={schedule.status} audience={audience} />
        </Box>
        <Box
          sx={{
            px: { xs: 2, sm: 3 },
            py: 2.5,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: 'minmax(260px, 380px) 1fr' },
            gap: { xs: 3, md: 5 },
            alignItems: 'center',
          }}
        >
          <WeekAtAGlance days={days} />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: 'repeat(2, 1fr)',
                sm: 'repeat(3, auto)',
                lg: 'repeat(5, auto)',
              },
              gap: { xs: 2, sm: 4 },
              justifyContent: { md: 'start' },
            }}
          >
            {creditHours !== undefined && <Fact label="Credit hours" value={creditHours} />}
            <Fact label="Courses" value={summary.totalCourses} />
            <Fact label="Classes per week" value={summary.totalSessions} />
            <Fact label="Hours on campus" value={`${weeklyHours(days)} h`} />
            <Fact
              label="Days off"
              value={schedule.daysOff.length ? schedule.daysOff.join(', ') : 'None'}
            />
            {summary.hasClashes && (
              <Typography color="error" sx={{ fontWeight: 700, alignSelf: 'end' }}>
                Timetable clash
              </Typography>
            )}
          </Box>
        </Box>
        {schedule.updatedAt && (
          <Box
            sx={{
              px: { xs: 2, sm: 3 },
              py: 1,
              borderTop: 1,
              borderColor: 'divider',
              bgcolor: 'action.hover',
            }}
          >
            <Typography variant="caption" color="textSecondary">
              Last updated {dayjs(schedule.updatedAt).format('D MMM YYYY, HH:mm')}
            </Typography>
          </Box>
        )}
      </Paper>
    </Stack>
  );
}