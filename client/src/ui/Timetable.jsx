import { Box, Stack, Tooltip, Typography } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import dayjs from 'dayjs';
import { SLOT_TYPE_LABELS, SLOT_TYPE_ORDER, TIME_SLOTS, WEEK_DAYS, slotTone } from '../utils/scheduleConstants';
import { palette } from './themeVars';

// THE weekly timetable of Wovn. Every schedule in the app (my schedule, a student's schedule, the draft editor,
// schedule templates, swap groups) renders through this one component, so they all look the same:
// the six GUC days (Saturday to Thursday) as rows on the left and the four GUC slots as columns across the top.
//
//   days = [{ day: 'Sunday', isDayOff, sessions: [session] }]   (every day you pass is shown, in WEEK_DAYS order)
//   session = { key, code, detail, type: 'lecture' | 'tutorial' | 'lab', week: 'A' | 'B' | null,
//               startTime, endTime, hasClash, tooltip }
//   highlightToday  marks today's row (use it for a person's own week, not for previews)
//   label           accessible name of the timetable
//   onSessionClick  optional (session) => void: every session becomes a button (for example to open course details)
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const slotIndexOf = (session) =>
  TIME_SLOTS.findIndex((slot) => overlaps(slot, { start: session.startTime, end: session.endTime }));
const SHORT_DAYS = { Saturday: 'Sat', Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu' };

function SessionBlock({ session, compact, onClick }) {
  const clickable = Boolean(onClick);
  const block = (
    <Box
      component={clickable ? 'button' : 'div'}
      type={clickable ? 'button' : undefined}
      onClick={clickable ? () => onClick(session) : undefined}
      aria-label={clickable ? session.ariaLabel ?? session.tooltip ?? `${session.code}${session.detail ? `, ${session.detail}` : ''}` : undefined}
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
          width: '100%',
          textAlign: 'left',
          font: 'inherit',
          cursor: clickable ? 'pointer' : 'default',
          transition: 'transform 120ms ease, box-shadow 120ms ease',
          ...(clickable && {
            '&:hover': { transform: 'translateY(-1px)', boxShadow: `0 0 0 1px ${tone.border}` },
            '&:focus-visible': { outline: `2px solid ${p.primary.main}`, outlineOffset: 1 },
          }),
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

export default function Timetable({
  days,
  highlightToday = false,
  label = 'Weekly schedule',
  legend = true,
  onSessionClick,
}) {
  const today = highlightToday ? dayjs().format('dddd') : null;
  const ordered = WEEK_DAYS.map((name) => days.find((d) => d.day === name)).filter(Boolean);
  const unplaced = [];
  const rows = ordered.map(({ day, isDayOff, sessions = [] }) => {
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
  const DAY_COL = 104;

  return (
    <Box>
      {/* The grid shrinks to its container (UI revamp): columns go down to 96px and the day names shorten
          below 760px of available width, so the week fits in narrow panes such as the draft editor without
          a horizontal scrollbar. Only phones (under ~560px) still scroll. */}
      <Box sx={{ overflowX: 'auto', pb: 0.5, containerType: 'inline-size' }}>
        <Box
          role="region"
          aria-label={label}
          sx={{
            display: 'grid',
            gridTemplateColumns: `minmax(52px, ${DAY_COL}px) repeat(${TIME_SLOTS.length}, minmax(96px, 1fr))`,
            gap: 0.5,
            minWidth: 52 + TIME_SLOTS.length * 100,
            '& .tt-day-short': { display: 'none' },
            '@container (max-width: 760px)': {
              '& .tt-day-short': { display: 'inline' },
              '& .tt-day-long': { display: 'none' },
            },
          }}
        >
          {/* Header row: the slots and their times */}
          <Box sx={{ gridColumn: 1, gridRow: 1, position: 'sticky', left: 0, zIndex: 1, bgcolor: 'background.default' }} />
          {TIME_SLOTS.map((slot, slotIndex) => (
            <Box
              key={slot.label}
              sx={{
                gridColumn: slotIndex + 2,
                gridRow: 1,
                px: 1,
                py: 0.75,
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'baseline',
                columnGap: 1,
              }}
            >
              <Typography sx={{ fontSize: 12.5, fontWeight: 700 }}>{slot.label}</Typography>
              <Typography
                sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 10.5, color: 'text.secondary' })}
              >
                {slot.start}–{slot.end}
              </Typography>
            </Box>
          ))}

          {rows.map(({ day, isDayOff, cells }, dayIndex) => {
            const isToday = day === today;
            const gridRow = dayIndex + 2;
            return [
              /* Day label, sticky on narrow screens */
              <Box
                key={`${day}-label`}
                sx={(t) => ({
                  gridColumn: 1,
                  gridRow,
                  position: 'sticky',
                  left: 0,
                  zIndex: 1,
                  bgcolor: 'background.default',
                  pr: 1,
                  pl: 0.5,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  borderLeft: '3px solid',
                  borderColor: isToday ? palette(t).thread?.main ?? palette(t).primary.main : 'transparent',
                })}
              >
                <Typography
                  component="span"
                  sx={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}
                  color={isToday ? 'text.primary' : 'text.secondary'}
                >
                  <Box component="span" className="tt-day-short">
                    {SHORT_DAYS[day] ?? day}
                  </Box>
                  <Box component="span" className="tt-day-long">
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
              </Box>,
              isDayOff ? (
                <Box
                  key={`${day}-off`}
                  sx={(t) => ({
                    gridColumn: `2 / span ${TIME_SLOTS.length}`,
                    gridRow,
                    minHeight: 52,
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
              ) : (
                cells.map((cell, slotIndex) => (
                  <Box
                    key={`${day}-${TIME_SLOTS[slotIndex].label}`}
                    sx={(t) => ({
                      gridColumn: slotIndex + 2,
                      gridRow,
                      minHeight: 72,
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
                      <SessionBlock
                        key={s.key ?? `${s.code}-${i}`}
                        session={s}
                        compact={cell.length > 1}
                        onClick={onSessionClick}
                      />
                    ))}
                  </Box>
                ))
              ),
            ];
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
