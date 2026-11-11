import Timetable from '../ui/Timetable';
import { SLOT_DAYS } from '../utils/constants';

// "Lecture - C3.201" -> 'lecture', so previews built from title/subtitle get the right slot colour.
const typeFrom = (session) => {
  if (session.type) return session.type;
  const match = /^(lecture|tutorial|lab)\b/i.exec(session.subtitle ?? '');
  return match ? match[1].toLowerCase() : undefined;
};

// Weekly timetable, Saturday to Thursday, for previews (schedule templates, swap groups). Drawn by the shared
// Timetable (src/ui/Timetable.jsx), so it looks like every other schedule in the app. Days without sessions are
// shown as days off; sessions held every other week show Wk A / Wk B.
// sessions: [{ key, day, startTime, endTime, title, subtitle, week, type? }] (week: 'A' | 'B' | undefined)
export default function WeeklySchedule({ sessions }) {
  const days = SLOT_DAYS.map((day) => {
    const daySessions = sessions.filter((s) => s.day === day);
    return {
      day,
      isDayOff: daySessions.length === 0,
      sessions: daySessions.map((s) => ({
        key: s.key,
        code: s.title,
        detail: s.subtitle,
        type: typeFrom(s),
        week: s.week ?? null,
        startTime: s.startTime,
        endTime: s.endTime,
        hasClash: !!s.hasClash,
      })),
    };
  });
  return <Timetable days={days} />;
}
