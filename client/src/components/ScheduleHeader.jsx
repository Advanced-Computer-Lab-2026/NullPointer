import dayjs from 'dayjs';
import { Box, Stack, Typography } from '@mui/material';
import { palette } from '../ui/themeVars';
import CheckIcon from '@mui/icons-material/Check';
import PageHeader from './PageHeader';
import { SCHEDULE_STATUSES, TIME_SLOTS, slotTone, weeklyHours } from '../utils/scheduleConstants';

const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const slotIndexOf = (s) =>
  TIME_SLOTS.findIndex((slot) => overlaps(slot, { start: s.startTime, end: s.endTime }));

// The schedule's status as a badge, with what it means for this audience.
function StatusBadge({ status, audience }) {
  const info = SCHEDULE_STATUSES[status] ?? { label: status, student: '', staff: '' };
  const final = status === 'processed';
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ alignItems: { sm: 'center' } }}
    >
      <Stack
        direction="row"
        spacing={0.75}
        sx={(theme) => {
          const p = palette(theme);
          return {
            alignSelf: 'flex-start',
            alignItems: 'center',
            px: 1.25,
            py: 0.5,
            borderRadius: 0.75,
            fontWeight: 700,
            color: final ? 'success.main' : p.thread?.ink ?? 'text.secondary',
            bgcolor: final ? `rgba(${p.success.mainChannel} / 0.14)` : p.thread?.soft ?? 'action.hover',
          };
        }}
      >
        {final && <CheckIcon sx={{ fontSize: 16 }} />}
        <Typography variant="body2" sx={{ fontWeight: 700, color: 'inherit' }}>
          {info.label}
        </Typography>
      </Stack>
      {info[audience] && (
        <Typography variant="body2" color="textSecondary">
          {info[audience]}
        </Typography>
      )}
    </Stack>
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
      <Typography sx={(t) => ({ fontFamily: t.typography.fontFamilyDisplay, fontWeight: 700, fontSize: '1.15rem', fontVariantNumeric: 'tabular-nums' })}>
        {value}
      </Typography>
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

      <Box
        sx={(t) => ({
          borderRadius: 1,
          overflow: 'hidden',
          border: '1.5px dashed',
          borderColor: palette(t).seam ?? palette(t).divider,
          bgcolor: 'background.paper',
        })}
      >
        <Box sx={{ px: { xs: 2, sm: 3 }, py: 2.25, borderBottom: 1, borderColor: 'divider' }}>
          <StatusBadge status={schedule.status} audience={audience} />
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
              bgcolor: 'background.default',
            }}
          >
            <Typography variant="caption" color="textSecondary">
              Last updated {dayjs(schedule.updatedAt).format('D MMM YYYY, HH:mm')}
            </Typography>
          </Box>
        )}
      </Box>
    </Stack>
  );
}
