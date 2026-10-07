import dayjs from 'dayjs';
import { Box, Stack, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import {
  SLOT_TYPE_LABELS,
  SLOT_TYPE_ORDER,
  TIME_SLOTS,
  slotTone,
  weekLabel,
} from '../utils/scheduleConstants';

const overlaps = (a, b) => a.start < b.end && b.start < a.end;

function slotIndexOf(session) {
  return TIME_SLOTS.findIndex((slot) =>
    overlaps(slot, { start: session.startTime, end: session.endTime }),
  );
}

const typeLabel = (type) => SLOT_TYPE_LABELS[type] ?? type;
const todayName = () => dayjs().format('dddd');

function SessionCard({ session, compact }) {
  return (
    <Tooltip
      arrow
      title={`${session.courseCode} ${session.courseName}, ${typeLabel(session.type)} group ${session.groupNumber}, ${session.startTime}–${session.endTime}, room ${session.room}${session.week ? `, ${weekLabel(session.week).toLowerCase()}` : ''}${session.instructors?.length ? `, ${session.instructors.join(', ')}` : ''}`}
    >
      <Box
        sx={(theme) => {
          const tone = slotTone(theme, session.type);
          return {
            flex: 1,
            minHeight: 0,
            px: 1.25,
            py: compact ? 0.5 : 1,
            borderRadius: 1.5,
            bgcolor: tone.bg,
            borderLeft: `3px ${session.week ? 'dashed' : 'solid'} ${
              session.hasClash ? theme.palette.error.main : tone.main
            }`,
            outline: session.hasClash ? `1px solid ${theme.palette.error.main}` : 'none',
            overflow: 'hidden',
          };
        }}
      >
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
          <Typography variant="body2" sx={{ fontWeight: 700, lineHeight: 1.3 }} noWrap>
            {session.courseCode}
          </Typography>
          {session.hasClash && <WarningAmberIcon color="error" sx={{ fontSize: 16 }} />}
          {session.week && (
            <Typography
              variant="caption"
              sx={{ ml: 'auto', fontWeight: 700, color: 'text.secondary', whiteSpace: 'nowrap' }}
            >
              Wk {session.week}
            </Typography>
          )}
        </Stack>
        <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
          <Typography
            variant="caption"
            noWrap
            sx={(theme) => ({ fontWeight: 600, color: slotTone(theme, session.type).main })}
          >
            {typeLabel(session.type)} {session.groupNumber}
          </Typography>
          <Typography variant="caption" color="textSecondary" noWrap>
            {session.room}
          </Typography>
        </Stack>
        {!compact && (
          <Typography
            variant="caption"
            component="div"
            color="textSecondary"
            sx={{ fontVariantNumeric: 'tabular-nums' }}
            noWrap
          >
            {session.startTime}–{session.endTime}
          </Typography>
        )}
      </Box>
    </Tooltip>
  );
}

/**
 * Saturday–Thursday weekly calendar (REQ-031). Today's row is marked; days off are hatched.
 * Props: days = [{ day, isDayOff, sessions: [{ courseCode, courseName, type, groupNumber, startTime, endTime, room, hasClash }] }]
 */
export default function WeeklyCalendar({ days }) {
  const columns = `120px repeat(${TIME_SLOTS.length}, minmax(150px, 1fr))`;
  const today = todayName();
  const hasAlternating = days.some((d) => d.sessions.some((s) => s.week));

  // Put every session into its time-slot column; anything outside the standard slots is listed below.
  const unplaced = [];
  const rows = days.map(({ day, isDayOff, sessions }) => {
    const cells = TIME_SLOTS.map(() => []);
    for (const s of sessions) {
      const index = slotIndexOf(s);
      if (index === -1) unplaced.push({ day, ...s });
      else cells[index].push(s);
    }
    return { day, isDayOff, cells };
  });

  return (
    <Box>
      <Box
        sx={{
          overflowX: 'auto',
          border: 1,
          borderColor: 'divider',
          borderRadius: 3,
          bgcolor: 'background.paper',
        }}
      >
        <Box
          role="table"
          aria-label="Weekly schedule"
          sx={{ display: 'grid', gridTemplateColumns: columns, minWidth: 880 }}
        >
          {/* Header row: the GUC slots */}
          <Box role="columnheader" sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }} />
          {TIME_SLOTS.map((slot) => (
            <Box
              role="columnheader"
              key={slot.label}
              sx={{ px: 1.5, py: 1.5, borderBottom: 1, borderLeft: 1, borderColor: 'divider' }}
            >
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {slot.label} slot
              </Typography>
              <Typography
                variant="caption"
                color="textSecondary"
                sx={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {slot.start}–{slot.end}
              </Typography>
            </Box>
          ))}

          {/* Day rows */}
          {rows.map(({ day, isDayOff, cells }, r) => {
            const isToday = day === today;
            const last = r === rows.length - 1;
            return [
              <Box
                role="rowheader"
                key={`${day}-label`}
                sx={(theme) => ({
                  px: 2,
                  py: 1.5,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  borderBottom: last ? 0 : 1,
                  borderColor: 'divider',
                  boxShadow: isToday ? `inset 3px 0 0 ${theme.palette.primary.main}` : 'none',
                  bgcolor: isToday ? alpha(theme.palette.primary.main, 0.06) : 'transparent',
                })}
              >
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {day}
                </Typography>
                {isToday && (
                  <Typography variant="caption" color="primary" sx={{ fontWeight: 600 }}>
                    Today
                  </Typography>
                )}
              </Box>,
              isDayOff ? (
                <Box
                  key={`${day}-off`}
                  sx={(theme) => ({
                    gridColumn: `span ${TIME_SLOTS.length}`,
                    minHeight: 84,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderLeft: 1,
                    borderBottom: last ? 0 : 1,
                    borderColor: 'divider',
                    backgroundImage: `repeating-linear-gradient(135deg, transparent 0 8px, ${alpha(
                      theme.palette.text.primary,
                      0.04,
                    )} 8px 16px)`,
                  })}
                >
                  <Typography variant="body2" color="textSecondary" sx={{ fontWeight: 600 }}>
                    Day off
                  </Typography>
                </Box>
              ) : (
                cells.map((cell, i) => (
                  <Box
                    key={`${day}-${TIME_SLOTS[i].label}`}
                    sx={(theme) => ({
                      p: 0.75,
                      minHeight: 84,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 0.5,
                      borderLeft: 1,
                      borderBottom: last ? 0 : 1,
                      borderColor: 'divider',
                      bgcolor: isToday ? alpha(theme.palette.primary.main, 0.03) : 'transparent',
                    })}
                  >
                    {cell.map((s) => (
                      <SessionCard key={s.slotId} session={s} compact={cell.length > 1} />
                    ))}
                  </Box>
                ))
              ),
            ];
          })}
        </Box>
      </Box>

      {/* Legend */}
      <Stack direction="row" spacing={2.5} sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
        {SLOT_TYPE_ORDER.map((type) => (
          <Stack key={type} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box
              sx={(theme) => {
                const tone = slotTone(theme, type);
                return {
                  width: 14,
                  height: 14,
                  borderRadius: 0.5,
                  bgcolor: tone.bg,
                  borderLeft: `3px solid ${tone.main}`,
                };
              }}
            />
            <Typography variant="caption" color="textSecondary">
              {typeLabel(type)}
            </Typography>
          </Stack>
        ))}
        {hasAlternating && (
          <Typography variant="caption" color="textSecondary">
            Dashed edge, Wk A or Wk B: held every other week.
          </Typography>
        )}
        <Typography variant="caption" color="textSecondary">
          Friday is the weekend.
        </Typography>
      </Stack>

      {unplaced.length > 0 && (
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
          Outside the standard slots:{' '}
          {unplaced
            .map(
              (s) =>
                `${s.courseCode} ${typeLabel(s.type)} ${s.groupNumber} (${s.day} ${s.startTime}–${s.endTime}, ${s.room}${s.week ? `, week ${s.week}` : ''})`,
            )
            .join('; ')}
        </Typography>
      )}
    </Box>
  );
}
