import { SLOT_TYPE_LABELS } from './constants';

// Maps the sessions of a swap group (REQ-034 to 036 API shape) to the shape WeeklySchedule expects.
export function toScheduleSessions(sessions) {
  return (sessions ?? []).map((s) => ({
    key: `${s.slotId ?? `${s.courseCode}-${s.day}-${s.startTime}`}${s.week ?? ''}`,
    day: s.day,
    startTime: s.startTime,
    endTime: s.endTime,
    title: s.courseCode,
    subtitle: `${SLOT_TYPE_LABELS[s.slotType] ?? s.slotType} - ${s.room}`,
    week: s.week ?? undefined,
  }));
}
