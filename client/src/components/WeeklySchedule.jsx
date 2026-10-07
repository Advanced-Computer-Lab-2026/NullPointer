import { Fragment } from 'react';
import { Box, Chip, Divider, Paper, Typography } from '@mui/material';
import { SLOT_DAYS } from '../utils/constants';

// Groups a day's sessions (already sorted by start time). Sessions sharing the same start and end
// time are merged into one group only when there are at least two and every one has a week;
// merged groups are ordered Week A first, then Week B. All other sessions stay single groups.
function groupDaySessions(daySessions) {
  const byTime = new Map();
  daySessions.forEach((s) => {
    const timeKey = `${s.startTime}-${s.endTime}`;
    if (!byTime.has(timeKey)) byTime.set(timeKey, []);
    byTime.get(timeKey).push(s);
  });
  const groups = [];
  byTime.forEach((list, timeKey) => {
    if (list.length > 1 && list.every((s) => s.week === 'A' || s.week === 'B')) {
      const ordered = [...list].sort((a, b) => a.week.localeCompare(b.week));
      groups.push({ key: `${timeKey}-${ordered.map((s) => s.key).join('|')}`, sessions: ordered });
    } else {
      list.forEach((s) => groups.push({ key: s.key, sessions: [s] }));
    }
  });
  return groups;
}

// Builds the per-day groups, the sorted union of distinct time slots across all days, and a map
// from "day|timeKey" to the groups placed in that cell (used for the time-aligned wide layout).
function buildTimetable(sessions) {
  const byDay = {};
  const slotMap = new Map();
  const cells = new Map();
  SLOT_DAYS.forEach((day) => {
    const daySessions = sessions
      .filter((s) => s.day === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const groups = groupDaySessions(daySessions);
    byDay[day] = groups;
    groups.forEach((group) => {
      const { startTime, endTime } = group.sessions[0];
      const timeKey = `${startTime}-${endTime}`;
      slotMap.set(timeKey, { startTime, endTime });
      const cellKey = `${day}|${timeKey}`;
      if (!cells.has(cellKey)) cells.set(cellKey, []);
      cells.get(cellKey).push(group);
    });
  });
  const slots = [...slotMap.entries()]
    .sort(
      ([, a], [, b]) =>
        a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime),
    )
    .map(([timeKey]) => timeKey);
  return { byDay, slots, cells };
}

// One box for a single session or a merged group of alternating sessions: the time once, then one
// divided row per session with the week chip on its own line above the title and subtitle.
function SessionBox({ group }) {
  return (
    <Paper variant="outlined" sx={{ p: 1, height: '100%' }}>
      <Typography variant="caption" color="text.secondary" display="block">
        {group.sessions[0].startTime}-{group.sessions[0].endTime}
      </Typography>
      {group.sessions.map((s, index) => (
        <Fragment key={s.key}>
          {index > 0 && <Divider sx={{ my: 0.75 }} />}
          <Box sx={{ minWidth: 0 }}>
            {s.week && (
              <Chip size="small" variant="outlined" label={`Week ${s.week}`} sx={{ mb: 0.5 }} />
            )}
            <Typography variant="body2" fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
              {s.title}
            </Typography>
            {s.subtitle && (
              <Typography variant="caption" display="block" sx={{ overflowWrap: 'anywhere' }}>
                {s.subtitle}
              </Typography>
            )}
          </Box>
        </Fragment>
      ))}
    </Paper>
  );
}

// Weekly timetable, Saturday to Thursday. Days without sessions are shown as days off.
// Alternating sessions that share a time slot are shown together in one box. Below the lg
// breakpoint each day is a block; from lg up one grid aligns boxes by time across all days.
// sessions: [{ key, day, startTime, endTime, title, subtitle, week }] (week: 'A' | 'B' | undefined)
export default function WeeklySchedule({ sessions }) {
  const { byDay, slots, cells } = buildTimetable(sessions);
  return (
    <>
      <Box
        sx={{
          display: { xs: 'grid', lg: 'none' },
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
          gap: 1,
        }}
      >
        {SLOT_DAYS.map((day) => (
          <Box key={day}>
            <Typography variant="subtitle2" align="center" gutterBottom>
              {day}
            </Typography>
            {byDay[day].length === 0 && (
              <Typography variant="body2" color="text.secondary" align="center">
                Day off
              </Typography>
            )}
            {byDay[day].map((group) => (
              <Box key={group.key} sx={{ mb: 1 }}>
                <SessionBox group={group} />
              </Box>
            ))}
          </Box>
        ))}
      </Box>

      <Box
        sx={{
          display: { xs: 'none', lg: 'grid' },
          gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
          columnGap: 1,
          rowGap: 1,
          alignItems: 'stretch',
        }}
      >
        {SLOT_DAYS.map((day, dayIndex) => (
          <Fragment key={day}>
            <Typography
              variant="subtitle2"
              align="center"
              sx={{ gridColumn: dayIndex + 1, gridRow: 1 }}
            >
              {day}
            </Typography>
            {byDay[day].length === 0 && (
              <Typography
                variant="body2"
                color="text.secondary"
                align="center"
                sx={{ gridColumn: dayIndex + 1, gridRow: 2 }}
              >
                Day off
              </Typography>
            )}
            {slots.map((timeKey, slotIndex) => {
              const groups = cells.get(`${day}|${timeKey}`);
              if (!groups) return null;
              return (
                <Box
                  key={timeKey}
                  sx={{
                    gridColumn: dayIndex + 1,
                    gridRow: slotIndex + 2,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                  }}
                >
                  {groups.map((group) => (
                    <Box key={group.key} sx={{ flex: 1 }}>
                      <SessionBox group={group} />
                    </Box>
                  ))}
                </Box>
              );
            })}
          </Fragment>
        ))}
      </Box>
    </>
  );
}
