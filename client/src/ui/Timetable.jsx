import { Box, Stack, Tooltip, Typography } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import dayjs from 'dayjs';
import { SLOT_TYPE_LABELS, SLOT_TYPE_ORDER, TIME_SLOTS, WEEK_DAYS, slotTone } from '../utils/scheduleConstants';
import { palette } from './themeVars';

// THE weekly timetable of Wovn. Every schedule in the app (my schedule, a student's schedule, the draft editor,
// schedule templates, swap groups) renders through this one component, so they all look the same:
// the six GUC days (Saturday to Thursday) as columns and the five GUC slots as rows.
//
//   days = [{ day: 'Sunday', isDayOff, sessions: [session] }]   (every day you pass is shown, in WEEK_DAYS order)
//   session = { key, code, detail, type: 'lecture' | 'tutorial' | 'lab', week: 'A' | 'B' | null,
//               startTime, endTime, hasClash, tooltip }
//   highlightToday  marks today's column (use it for a person's own week, not for previews)
//   label           accessible name of the timetable
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const slotIndexOf = (session) =>
  TIME_SLOTS.findIndex((slot) => overlaps(slot, { start: session.startTime, end: session.endTime }));
const SHORT_DAYS = { Saturday: 'Sat', Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu' };

function SessionBlock({ session, compact }) {
  const block = (
    <Box
      sx={(theme) => {
        const tone = slotTone(theme, session.type);
        const p = palette(theme);
        return {
          px: 1,
          py: compact ? 0.5 : 0.75,
          borderRadius: 0.75,
          bgcolor: tone.bg,
          color: 'text.primary',
          border: `1px ${session.week ? 'dashed' : 'solid'} ${session.hasClash ? p.error.main : tone.border}`,
          boxShadow: session.hasClash ? `0 0 0 1px ${p.error.main}` : 'none',
          minWidth: 0,
          overflow: 'hidden',
        };
      }}
    >
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, minWidth: 0 }}>
        <Typography
          noWrap
          sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 12, fontWeight: 600, lineHeight: 1.35 })}
        >
          {session.code}
        </Typography>
        {session.hasClash && <WarningAmberIcon color="error" sx={{ fontSize: 15 }} aria-label="Clash" />}
        {session.week && (
          <Typography
            variant="caption"
            sx={{ ml: 'auto', fontWeight: 700, color: 'text.secondary', whiteSpace: 'nowrap', lineHeight: 1.35 }}
          >
            Wk {session.week}
          </Typography>
        )}
      </Stack>
      {session.detail && (
        <Typography
          variant="caption"
          noWrap={compact}
          sx={(theme) => ({
            display: 'block',
            fontWeight: 600,
            lineHeight: 1.3,
            color: slotTone(theme, session.type).main,
            overflowWrap: 'anywhere',
          })}
        >
          {session.detail}
        </Typography>
      )}
      {!compact && session.startTime && (
        <Typography
          variant="caption"
          sx={(t) => ({
            display: 'block',
            fontFamily: t.typography.fontFamilyMono,
            fontSize: 10.5,
            color: 'text.secondary',
            lineHeight: 1.35,
          })}
        >
          {session.startTime}–{session.endTime}
        </Typography>
      )}
    </Box>
  );
  return session.tooltip ? (
    <Tooltip title={session.tooltip} placement="top">
      {block}
    </Tooltip>
  ) : (
    block
  );
}

export function TimetableLegend({ hasAlternating = false, hasClash = false, note = 'Friday is the weekend.' }) {
  return (
    <Stack direction="row" sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center', columnGap: 2.5, rowGap: 1 }}>
      {SLOT_TYPE_ORDER.map((type) => (
        <Stack key={type} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box
            sx={(theme) => {
              const tone = slotTone(theme, type);
              return { width: 12, height: 12, borderRadius: 0.4, bgcolor: tone.bg, border: `1px solid ${tone.border}` };
            }}
          />
          <Typography variant="caption" color="text.secondary">
            {SLOT_TYPE_LABELS[type]}
          </Typography>
        </Stack>
      ))}
      {hasAlternating && (
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 12, height: 12, borderRadius: 0.4, border: '1px dashed', borderColor: 'text.secondary' }} />
          <Typography variant="caption" color="text.secondary">
            Dashed, Wk A or Wk B: every other week
          </Typography>
        </Stack>
      )}
      {hasClash && (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <WarningAmberIcon color="error" sx={{ fontSize: 15 }} />
          <Typography variant="caption" color="text.secondary">
            Clash
          </Typography>
        </Stack>
      )}
      {note && (
        <Typography variant="caption" color="text.secondary">
          {note}
        </Typography>
      )}
    </Stack>
  );
}

export default function Timetable({ days, highlightToday = false, label = 'Weekly schedule', legend = true }) {
  const today = highlightToday ? dayjs().format('dddd') : null;
  const ordered = WEEK_DAYS.map((name) => days.find((d) => d.day === name)).filter(Boolean);
  const unplaced = [];
  const columns = ordered.map(({ day, isDayOff, sessions = [] }) => {
    const cells = TIME_SLOTS.map(() => []);
    for (const s of sessions) {
      const index = slotIndexOf(s);
      if (index === -1) unplaced.push({ day, ...s });
      else cells[index].push(s);
    }
    return { day, isDayOff: isDayOff ?? sessions.length === 0, cells };
  });
  const all = ordered.flatMap((d) => d.sessions ?? []);
  const hasAlternating = all.some((s) => s.week);
  const hasClash = all.some((s) => s.hasClash);

  return (
    <Box>
      <Box sx={{ overflowX: 'auto', pb: 0.5 }}>
        <Box
          role="region"
          aria-label={label}
          sx={{
            display: 'grid',
            gridTemplateColumns: `76px repeat(${columns.length}, minmax(118px, 1fr))`,
            gap: 0.5,
            minWidth: 76 + columns.length * 122,
          }}
        >
          {/* Header row: the days */}
          <Box />
          {columns.map(({ day }, dayIndex) => {
            const isToday = day === today;
            return (
              <Box
                key={day}
                sx={(t) => ({
                  gridColumn: dayIndex + 2,
                  gridRow: 1,
                  px: 1,
                  py: 0.75,
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 0.75,
                  borderBottom: '2px solid',
                  borderColor: isToday ? palette(t).thread?.main ?? palette(t).primary.main : 'transparent',
                })}
              >
                <Typography
                  component="span"
                  sx={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}
                  color={isToday ? 'text.primary' : 'text.secondary'}
                >
                  <Box component="span" sx={{ display: { xs: 'inline', md: 'none' } }}>
                    {SHORT_DAYS[day] ?? day}
                  </Box>
                  <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
                    {day}
                  </Box>
                </Typography>
                {isToday && (
                  <Typography
                    component="span"
                    variant="caption"
                    sx={(t) => ({ fontWeight: 700, color: palette(t).thread?.ink ?? palette(t).primary.main })}
                  >
                    Today
                  </Typography>
                )}
              </Box>
            );
          })}

          {/* Slot labels */}
          {TIME_SLOTS.map((slot, slotIndex) => (
            <Box
              key={slot.label}
              sx={{ gridColumn: 1, gridRow: slotIndex + 2, py: 1, pr: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}
            >
              <Typography sx={{ fontSize: 12.5, fontWeight: 700 }}>{slot.label}</Typography>
              <Typography
                sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 10.5, color: 'text.secondary', lineHeight: 1.4 })}
              >
                {slot.start}
                <br />
                {slot.end}
              </Typography>
            </Box>
          ))}

          {/* Cells */}
          {columns.map(({ day, isDayOff, cells }, dayIndex) => {
            const isToday = day === today;
            if (isDayOff) {
              return (
                <Box
                  key={`${day}-off`}
                  sx={(t) => ({
                    gridColumn: dayIndex + 2,
                    gridRow: `2 / span ${TIME_SLOTS.length}`,
                    borderRadius: 0.75,
                    display: 'grid',
                    placeItems: 'center',
                    backgroundColor: palette(t).background.paper,
                    backgroundImage: `repeating-linear-gradient(135deg, ${palette(t).divider} 0 1px, transparent 1px 8px)`,
                  })}
                >
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ fontWeight: 600, px: 1, py: 0.25, borderRadius: 0.5, bgcolor: 'background.paper' }}
                  >
                    Day off
                  </Typography>
                </Box>
              );
            }
            return cells.map((cell, slotIndex) => (
              <Box
                key={`${day}-${TIME_SLOTS[slotIndex].label}`}
                sx={(t) => ({
                  gridColumn: dayIndex + 2,
                  gridRow: slotIndex + 2,
                  minHeight: 76,
                  p: 0.5,
                  borderRadius: 0.75,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.5,
                  bgcolor: 'background.paper',
                  boxShadow: isToday
                    ? `inset 0 0 0 1px ${palette(t).thread?.main ?? palette(t).primary.main}`
                    : `inset 0 0 0 1px ${palette(t).divider}`,
                })}
              >
                {cell.map((s, i) => (
                  <SessionBlock key={s.key ?? `${s.code}-${i}`} session={s} compact={cell.length > 1} />
                ))}
              </Box>
            ));
          })}
        </Box>
      </Box>

      {legend && <TimetableLegend hasAlternating={hasAlternating} hasClash={hasClash} />}

      {unplaced.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Outside the standard slots:{' '}
          {unplaced
            .map((s) => `${s.code}${s.detail ? ` ${s.detail}` : ''} (${s.day} ${s.startTime}–${s.endTime}${s.week ? `, week ${s.week}` : ''})`)
            .join('; ')}
        </Typography>
      )}
    </Box>
  );
}
