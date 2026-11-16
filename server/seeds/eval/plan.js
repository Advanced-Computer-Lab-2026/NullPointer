// The slots of each evaluation advising student's draft, worked out from the timetable. Pure: no database, so
// tests/eval-seed.test.js checks every draft against the real validation rules before anything is seeded.
import { cohortCourses } from './curriculum.js';

// Two sessions meet when they are on the same day and their times overlap (touching times do not).
export const overlaps = (a, b) =>
  a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

// The course codes of the student's draft, in the order they are added:
//   mandatory  failed or unattended courses offered this term, chosen first (REQ-063)
//   own        courses of the student's own cohort ('cohort' = all of them), in the student's group
//   extra      courses of other cohorts inside the allowance, in whichever group does not clash
//   paid       courses above the allowance, added once their extra-hours request is paid or deferred
export function draftCourses(student) {
  const cohort = cohortCourses(student.major, student.currentSemester).map((c) => c.code);
  const own = student.courses === 'cohort' ? cohort : (student.courses ?? []);
  return {
    mandatory: student.mandatory ?? [],
    own,
    extra: student.extraCourses ?? [],
    paid: student.paidCourses ?? [],
  };
}

// The sessions of `code` in the first group, starting with `preferredGroup`, that does not meet any of `taken`.
export function pickCourse(timetable, code, preferredGroup, taken = []) {
  const groups = timetable.groupsOf(code);
  const order = [
    ...groups.filter((g) => g === preferredGroup),
    ...groups.filter((g) => g !== preferredGroup),
  ];
  for (const group of order) {
    const slots = timetable.slotsOf(code, group);
    if (!slots.some((slot) => taken.some((other) => overlaps(slot, other)))) return slots;
  }
  throw new Error(`No group of ${code} fits the rest of the schedule`);
}

// The sessions of a list of courses, each in the preferred group when it fits: [{ code, slotId, week, type, day, ... }].
export function pickCourses(timetable, codes, preferredGroup, taken = []) {
  const picked = [...taken];
  for (const code of codes) picked.push(...pickCourse(timetable, code, preferredGroup, picked));
  return picked.slice(taken.length);
}

// The first draft of a student, before any extra hours: every session of the mandatory, own and extra courses.
export function draftSlots(timetable, student) {
  const { mandatory, own, extra } = draftCourses(student);
  return pickCourses(timetable, [...mandatory, ...own, ...extra], student.group);
}

// A slot-change approval needs a replacement: another slot of the same course and type that does not meet the rest of
// the schedule. Returns { current, replacement } for the first session of `slots` that has one, skipping `skip` slot ids.
export function findReplaceable(timetable, slots, skip = new Set()) {
  for (const current of slots) {
    if (skip.has(String(current.slotId))) continue;
    const others = slots.filter((s) => s !== current);
    for (const group of timetable.groupsOf(current.code)) {
      const replacement = timetable.slotsOf(current.code, group).find(
        (s) =>
          s.type === current.type &&
          String(s.slotId) !== String(current.slotId) &&
          // an every-other-week session stays every-other-week, a weekly one weekly
          s.week === current.week &&
          !slots.some((own) => String(own.slotId) === String(s.slotId)) &&
          !others.some((other) => overlaps(s, other)),
      );
      if (replacement) return { current, replacement };
    }
  }
  return null;
}

// What saveDraft() takes: [{ offeringId, slotId, week }].
export const toEntries = (slots, offeringIdOf) =>
  slots.map((slot) => ({
    offeringId: String(offeringIdOf(slot.code)),
    slotId: String(slot.slotId),
    week: slot.week,
  }));
