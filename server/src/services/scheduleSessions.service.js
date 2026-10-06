import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import ScheduleTemplate from '../models/ScheduleTemplate.js';
import { SCHEDULE_KINDS } from '../config/constants.js';

// One call for every reader of a schedule (REQ-031/032/033/049): a standard schedule's sessions come
// from its group's template picks, an advising schedule's from its own entries. Day, time and room
// always come from Offering.slots, so they are never stale.

// Loads offerings with their course code in one query, keyed by offering id.
export async function loadOfferings(offeringIds) {
  const offerings = await Offering.find({ _id: { $in: offeringIds } })
    .populate({ path: 'course', model: Course, select: 'code' })
    .lean();
  return new Map(offerings.map((offering) => [String(offering._id), offering]));
}

// Finds an embedded slot of a loaded offering, or undefined.
export function findSlot(offering, slotId) {
  return offering?.slots.find((slot) => slot._id.equals(slotId));
}

// The picks of a template as flat { offering, slotId, week } items (week null = weekly).
export function templatePicks(template) {
  return template.courses.flatMap((course) =>
    course.slots.map((pick) => ({
      offering: course.offering,
      slotId: pick.slotId,
      week: pick.week ?? null,
    })),
  );
}

// The { offering, slotId, week } items a schedule is made of, by kind.
async function schedulePicks(schedule) {
  if (schedule.kind !== SCHEDULE_KINDS.STANDARD) {
    return (schedule.entries ?? []).map(({ offering, slotId, week }) => ({
      offering,
      slotId,
      week: week ?? null,
    }));
  }
  const template = schedule.template
    ? await ScheduleTemplate.findById(schedule.template).lean()
    : null;
  return template ? templatePicks(template) : [];
}

// A schedule's sessions: [{ offering, courseCode, slotType, slotId, week, day, startTime, endTime,
// room }]. week null means weekly. A pick whose offering or slot no longer exists is left out.
export async function getScheduleSessions(schedule) {
  const picks = await schedulePicks(schedule);
  if (picks.length === 0) return [];
  const offeringsById = await loadOfferings([...new Set(picks.map((p) => String(p.offering)))]);

  return picks.flatMap((pick) => {
    const offering = offeringsById.get(String(pick.offering));
    const slot = findSlot(offering, pick.slotId);
    if (!slot) return [];
    return [
      {
        offering: offering._id,
        courseCode: offering.course?.code ?? null,
        slotType: slot.type,
        slotId: slot._id,
        week: pick.week,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
      },
    ];
  });
}
