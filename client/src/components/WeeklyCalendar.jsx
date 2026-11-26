import Timetable from '../ui/Timetable';
import { SLOT_TYPE_LABELS, weekLabel } from '../utils/scheduleConstants';

const typeLabel = (type) => SLOT_TYPE_LABELS[type] ?? type;

/**
 * Saturday–Thursday weekly calendar (REQ-031). Drawn by the shared Timetable (src/ui/Timetable.jsx), so it looks
 * like every other schedule in the app. Today's row is marked; days off are hatched.
 * `onSessionClick(session)` (optional) makes every class a button; it receives the original session (REQ-033).
 * Props: days = [{ day, isDayOff, sessions: [{ courseCode, courseName, type, groupNumber, startTime, endTime, room,
 *          week, hasClash, instructors, slotId }] }]
 */
export default function WeeklyCalendar({ days, onSessionClick }) {
  const timetableDays = days.map(({ day, isDayOff, sessions }) => ({
    day,
    isDayOff,
    sessions: sessions.map((s) => ({
      source: s,
      key: s.slotId ?? `${s.courseCode}-${s.type}-${s.startTime}`,
      code: s.courseCode,
      detail: `${typeLabel(s.type)} ${s.groupNumber ?? ''} · ${s.room ?? ''}`.replace(/\s+·\s*$/, ''),
      type: s.type,
      week: s.week ?? null,
      startTime: s.startTime,
      endTime: s.endTime,
      hasClash: !!s.hasClash,
      tooltip: `${s.courseCode} ${s.courseName ?? ''}, ${typeLabel(s.type)} group ${s.groupNumber}, ${s.startTime}–${
        s.endTime
      }, room ${s.room}${s.week ? `, ${weekLabel(s.week).toLowerCase()}` : ''}${
        s.instructors?.length ? `, ${s.instructors.join(', ')}` : ''
      }`,
    })),
  }));
  return (
    <Timetable
      days={timetableDays}
      highlightToday
      onSessionClick={onSessionClick ? (session) => onSessionClick(session.source) : undefined}
    />
  );
}
