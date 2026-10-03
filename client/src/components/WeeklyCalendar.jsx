import { Box, Chip, Stack, Tooltip, Typography } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { SESSION_COLORS, SLOT_TYPE_LABELS, TIME_SLOTS } from '../utils/scheduleConstants';

const overlaps = (a, b) => a.start < b.end && b.start < a.end;

function slotIndexOf(session) {
  return TIME_SLOTS.findIndex((slot) =>
    overlaps(slot, { start: session.startTime, end: session.endTime }),
  );
}

function SessionCard({ session, compact }) {
  const color = SESSION_COLORS[session.type] ?? { bg: '#F3F4F6', border: '#9CA3AF' };
  const typeLabel = SLOT_TYPE_LABELS[session.type] ?? session.type;
  return (
    <Tooltip
      arrow
      title={`${session.courseCode} ${session.courseName} | ${typeLabel} ${session.groupNumber} | ${session.startTime}-${session.endTime} | ${session.room}${session.instructors?.length ? ` | ${session.instructors.join(', ')}` : ''}`}
    >
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          bgcolor: color.bg,
          borderLeft: `4px solid ${session.hasClash ? '#DC2626' : color.border}`,
          outline: session.hasClash ? '1px solid #DC2626' : 'none',
          borderRadius: 1,
          px: 1,
          py: compact ? 0.25 : 0.75,
          overflow: 'hidden',
        }}
      >
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
            {session.courseCode}
          </Typography>
          {session.hasClash && <WarningAmberIcon sx={{ fontSize: 16, color: '#DC2626' }} />}
        </Stack>
        <Typography variant="caption" component="div" noWrap>
          {typeLabel} {session.groupNumber} · {session.room}
        </Typography>
        {!compact && (
          <Typography variant="caption" component="div" color="text.secondary" noWrap>
            {session.startTime} - {session.endTime}
          </Typography>
        )}
      </Box>
    </Tooltip>
  );
}

/**
 * Saturday–Thursday weekly calendar (REQ-031).
 * Props: days = [{ day, isDayOff, sessions: [{ courseCode, courseName, type, groupNumber, startTime, endTime, room, hasClash }] }]
 */
export default function WeeklyCalendar({ days }) {
  const columns = `110px repeat(${TIME_SLOTS.length}, minmax(140px, 1fr))`;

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
      <Box sx={{ overflowX: 'auto' }}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: columns,
            minWidth: 820,
            border: 1,
            borderColor: 'divider',
            borderRadius: 2,
            overflow: 'hidden',
          }}
        >
          {/* Header row */}
          <Box sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', p: 1.5 }}>
            <Typography variant="subtitle2">Day</Typography>
          </Box>
          {TIME_SLOTS.map((slot) => (
            <Box
              key={slot.label}
              sx={{
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                p: 1,
                textAlign: 'center',
              }}
            >
              <Typography variant="subtitle2">{slot.label} slot</Typography>
              <Typography variant="caption">
                {slot.start} - {slot.end}
              </Typography>
            </Box>
          ))}

          {/* Day rows */}
          {rows.map(({ day, isDayOff, cells }) => [
            <Box
              key={`${day}-label`}
              sx={{
                bgcolor: 'grey.100',
                p: 1.5,
                borderTop: 1,
                borderColor: 'divider',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Typography variant="subtitle2">{day}</Typography>
            </Box>,
            isDayOff ? (
              <Box
                key={`${day}-off`}
                sx={{
                  gridColumn: `span ${TIME_SLOTS.length}`,
                  borderTop: 1,
                  borderColor: 'divider',
                  bgcolor: 'grey.50',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: 76,
                }}
              >
                <Chip label="Day off" size="small" variant="outlined" />
              </Box>
            ) : (
              cells.map((cell, i) => (
                <Box
                  key={`${day}-${TIME_SLOTS[i].label}`}
                  sx={{
                    borderTop: 1,
                    borderLeft: 1,
                    borderColor: 'divider',
                    p: 0.5,
                    minHeight: 76,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 0.5,
                  }}
                >
                  {cell.map((s) => (
                    <SessionCard key={s.slotId} session={s} compact={cell.length > 1} />
                  ))}
                </Box>
              ))
            ),
          ])}
        </Box>
      </Box>

      {/* Legend */}
      <Stack direction="row" spacing={2} sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
        {Object.entries(SESSION_COLORS).map(([type, c]) => (
          <Stack key={type} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box
              sx={{
                width: 14,
                height: 14,
                bgcolor: c.bg,
                borderLeft: `3px solid ${c.border}`,
                borderRadius: 0.5,
              }}
            />
            <Typography variant="caption">{SLOT_TYPE_LABELS[type]}</Typography>
          </Stack>
        ))}
      </Stack>

      {unplaced.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Outside the standard slots:{' '}
          {unplaced
            .map(
              (s) =>
                `${s.courseCode} ${SLOT_TYPE_LABELS[s.type] ?? s.type} ${s.groupNumber} (${s.day} ${s.startTime}-${s.endTime}, ${s.room})`,
            )
            .join('; ')}
        </Typography>
      )}
    </Box>
  );
}