// REQ-074: helpers for the draft editor. They turn the picked slots into the same weekly calendar shape the
// server sends (see WeeklyCalendar), so the advisor sees the week change before saving.
import { WEEK_DAYS, SLOT_TYPE_ORDER } from './scheduleConstants';

const overlaps = (a, b) => a.startTime < b.endTime && b.startTime < a.endTime;
// Week A and week B sessions never meet, so they cannot clash with each other.
const sameWeeks = (a, b) => !a.week || !b.week || a.week === b.week;

/** The picked slots as calendar sessions; picks whose offering or slot is unknown are skipped. */
export function sessionsFromPicks(offerings, picks) {
  const byId = new Map(offerings.map((o) => [o.id, o]));
  return picks.flatMap((pick) => {
    const offering = byId.get(pick.offeringId);
    const slot = offering?.slots.find((s) => s.id === pick.slotId);
    if (!slot) return [];
    return [
      {
        offeringId: offering.id,
        courseCode: offering.code,
        courseName: offering.name,
        creditHours: offering.creditHours,
        instructors: offering.instructors,
        slotId: slot.id,
        type: slot.type,
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
        week: pick.week ?? null,
      },
    ];
  });
}

/** Saturday–Thursday days with their sessions, days off and timetable clashes marked. */
export function buildDays(sessions) {
  return WEEK_DAYS.map((day) => {
    const own = sessions
      .filter((s) => s.day === day)
      .map((s) => ({ ...s, hasClash: false }))
      .sort(
        (a, b) =>
          a.startTime.localeCompare(b.startTime) ||
          SLOT_TYPE_ORDER.indexOf(a.type) - SLOT_TYPE_ORDER.indexOf(b.type),
      );
    for (let i = 0; i < own.length; i += 1) {
      for (let j = i + 1; j < own.length; j += 1) {
        if (overlaps(own[i], own[j]) && sameWeeks(own[i], own[j])) {
          own[i].hasClash = true;
          own[j].hasClash = true;
        }
      }
    }
    return { day, isDayOff: own.length === 0, sessions: own };
  });
}

/** Adds a slot, or removes it when it is already picked. */
export function togglePick(picks, offeringId, slotId) {
  return picks.some((p) => p.slotId === slotId)
    ? picks.filter((p) => p.slotId !== slotId)
    : [...picks, { offeringId, slotId, week: null }];
}

/** Sets a picked slot to every week (null), week A or week B. */
export const setPickWeek = (picks, slotId, week) =>
  picks.map((p) => (p.slotId === slotId ? { ...p, week: week || null } : p));

/** Removes every picked slot of one course. */
export const removeCourse = (picks, offeringId) => picks.filter((p) => p.offeringId !== offeringId);

/** True when the picks differ from the saved ones (order does not matter). */
export function hasChanges(saved, picks) {
  const key = (p) => `${p.slotId}|${p.week ?? ''}`;
  const a = saved.map(key).sort();
  const b = picks.map(key).sort();
  return a.length !== b.length || a.some((k, i) => k !== b[i]);
}

/**
 * REQ-076/077: the picked sessions that `slot` would overlap if it were added every week.
 * `ignoreSlotId` leaves out the slot being replaced (changing a slot). Week A and B picks still count, because the
 * new slot starts as every week.
 */
export function clashesWith(sessions, slot, ignoreSlotId = null) {
  return sessions.filter(
    (s) =>
      s.slotId !== slot.id && s.slotId !== ignoreSlotId && s.day === slot.day && overlaps(s, slot),
  );
}
