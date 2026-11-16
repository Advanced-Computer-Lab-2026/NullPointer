// Builds the evaluation term's offerings and slots. Pure (no database): slot _ids are created here so the
// templates and drafts can point to them before anything is saved.
//
// Rules the result follows (checked by tests/eval-seed.test.js):
//   - times are the GUC teaching slots the weekly calendar shows (1st 08:15-09:45 ... 5th 15:45-17:15)
//   - sessions per course follow sessionPlan(): 2 hours = 1 weekly session, an odd hour = 1 every-other-week
//     session (picked as week A); a course shared by several cohorts uses the same group-N slots for all of them
//   - within every cohort's group N nothing overlaps, and no room is used twice at the same time anywhere
import mongoose from 'mongoose';
import { SLOT_DAYS } from '../../src/config/constants.js';
import { getCourseHours, sessionPlan } from '../../src/services/scheduleTemplateRules.js';
import { cohortCourses, evalCourses } from './curriculum.js';
import { cohorts as defaultCohorts, extraOfferings as defaultExtras } from './data.js';

export const PERIODS = [
  ['08:15', '09:45'],
  ['10:00', '11:30'],
  ['11:45', '13:15'],
  ['13:45', '15:15'],
  ['15:45', '17:15'],
];
// Visit the 30 day/period cells in a spread-out order (7 and 30 share no factor, so every cell is visited once).
const ALL_CELLS = SLOT_DAYS.flatMap((day) =>
  PERIODS.map(([startTime, endTime]) => ({ day, startTime, endTime })),
);
const CELL_ORDER = ALL_CELLS.map((_, i) => ALL_CELLS[(i * 7) % ALL_CELLS.length]);
const cellKey = (cell) => `${cell.day} ${cell.startTime}`;

const ROOMS = {
  lecture: Array.from({ length: 20 }, (_, i) => `H${i + 1}`),
  tutorial: Array.from({ length: 40 }, (_, i) => `C${3 + (i % 3)}.${201 + Math.floor(i / 3)}`),
  lab: Array.from({ length: 20 }, (_, i) => `C${6 + (i % 2)}.${101 + Math.floor(i / 2)}`),
};
const CAPACITY = { lecture: 120, tutorial: 30, lab: 25 };

const INSTRUCTORS = [
  'Dr. Nadia Fawzy',
  'Dr. Hesham Sabry',
  'Dr. Rania Atallah',
  'Dr. Tamer Ghoneim',
  'Dr. Dalia Wahdan',
  'Dr. Ayman Salah',
  'Dr. Heba Zaki',
  'Dr. Mohab Rizk',
  'Dr. Yasmine Elshafei',
  'Dr. Waleed Hamza',
];

const cohortKey = (major, semester) => `${major} ${semester}`;

// Sessions a course needs: [{ type, alternating }].
export function sessionsNeeded(course) {
  const plan = sessionPlan(getCourseHours(course));
  return ['lecture', 'tutorial', 'lab'].flatMap((type) => [
    ...Array.from({ length: plan[type].weekly }, () => ({ type, alternating: false })),
    ...Array.from({ length: plan[type].alternating }, () => ({ type, alternating: true })),
  ]);
}

/**
 * `extras` are offerings on top of the cohort courses: [{ code, isPublished, avoid?, eligibleGroups? }]. An extra is
 * taken by the cohorts whose semester the catalogue recommends it for (the electives); `avoid` names the cohorts whose
 * timetable it must stay clear of instead, and `eligibleGroups` what the offering lists as its groups.
 *
 * Returns {
 *   offerings: [{ code, eligibleGroups, isPublished, instructors, slots: [{ _id, type, groupNumber, day, startTime, endTime, room, maxCapacity }] }],
 *   picksFor(major, semester, groupNumber, codes?) -> [{ code, slots: [{ slotId, week }] }],
 *   groupsOf(code) -> [1, 2, ...]            the group numbers the course is taught in,
 *   slotsOf(code, groupNumber) -> [{ slotId, week, type, groupNumber, day, startTime, endTime, room }]
 *                                            every session of the course for that group (a complete pick),
 * }
 */
export function buildTimetable({
  cohorts = defaultCohorts,
  catalogue,
  extras = defaultExtras,
} = {}) {
  const usedCells = new Map(); // "CS 7#1" -> Set of cell keys
  const usedRooms = new Map(); // cell key -> Set of rooms
  const alternatingSlots = new Set(); // slot ids picked every other week

  // Every offered course with the cohorts (and their group counts) that take it.
  const offered = new Map();
  cohorts.forEach((cohort) => {
    for (const course of cohortCourses(cohort.major, cohort.semester, catalogue)) {
      if (!offered.has(course.code))
        offered.set(course.code, { course, cohorts: [], isPublished: true });
      offered.get(course.code).cohorts.push(cohort);
    }
  });
  for (const extra of extras) {
    const course = evalCourses.find((c) => c.code === extra.code);
    if (!course) throw new Error(`Extra offering ${extra.code} is not in the evaluation catalogue`);
    const takers =
      extra.avoid ??
      cohorts.filter((c) =>
        course.recommendedSemesters.some(
          (s) => s.major === (c.major === 'CS' ? 'CSEN' : 'DMET') && s.semester === c.semester,
        ),
      );
    if (!takers.length)
      throw new Error(`Extra offering ${extra.code} has no cohort to be scheduled around`);
    offered.set(extra.code, {
      course,
      cohorts: takers,
      isPublished: extra.isPublished !== false,
      eligibleGroups: extra.eligibleGroups,
    });
  }

  const offerings = [];
  [...offered.values()].forEach(
    ({ course, cohorts: takers, isPublished, eligibleGroups }, offeringIndex) => {
      const groups = Math.max(...takers.map((c) => c.groups));
      const slots = [];
      for (let groupNumber = 1; groupNumber <= groups; groupNumber += 1) {
        const occupants = takers
          .filter((c) => c.groups >= groupNumber)
          .map((c) => `${cohortKey(c.major, c.semester)}#${groupNumber}`);
        occupants.forEach((k) => usedCells.has(k) || usedCells.set(k, new Set()));
        // Different groups (and courses) start looking at different cells, so timetables differ.
        const start = (groupNumber * 11 + offeringIndex * 5) % CELL_ORDER.length;

        for (const session of sessionsNeeded(course)) {
          let placed = false;
          for (let step = 0; step < CELL_ORDER.length && !placed; step += 1) {
            const cell = CELL_ORDER[(start + step) % CELL_ORDER.length];
            const key = cellKey(cell);
            if (occupants.some((k) => usedCells.get(k).has(key))) continue;
            const taken = usedRooms.get(key) ?? new Set();
            const room = ROOMS[session.type].find((r) => !taken.has(r));
            if (!room) continue;
            taken.add(room);
            usedRooms.set(key, taken);
            occupants.forEach((k) => usedCells.get(k).add(key));
            const slot = {
              _id: new mongoose.Types.ObjectId(),
              type: session.type,
              groupNumber,
              day: cell.day,
              startTime: cell.startTime,
              endTime: cell.endTime,
              room,
              maxCapacity: CAPACITY[session.type],
            };
            if (session.alternating) alternatingSlots.add(String(slot._id));
            slots.push(slot);
            placed = true;
          }
          if (!placed) throw new Error(`No free time left for ${course.code} group ${groupNumber}`);
        }
      }
      offerings.push({
        code: course.code,
        eligibleGroups:
          eligibleGroups ?? takers.map(({ major, semester }) => ({ major, semester })),
        isPublished,
        instructors: [INSTRUCTORS[offeringIndex % INSTRUCTORS.length]],
        slots,
      });
    },
  );

  const offeringOf = (code) => {
    const offering = offerings.find((o) => o.code === code);
    if (!offering) throw new Error(`${code} has no offering in this timetable`);
    return offering;
  };
  const weekOf = (slot) => (alternatingSlots.has(String(slot._id)) ? 'A' : null);

  // The group numbers a course is taught in.
  const groupsOf = (code) =>
    [...new Set(offeringOf(code).slots.map((s) => s.groupNumber))].sort((a, b) => a - b);

  // Every session of one course for one group, with its time (a complete pick of that course).
  const slotsOf = (code, groupNumber) =>
    offeringOf(code)
      .slots.filter((s) => s.groupNumber === groupNumber)
      .map((s) => ({
        code,
        slotId: s._id,
        week: weekOf(s),
        type: s.type,
        groupNumber: s.groupNumber,
        day: s.day,
        startTime: s.startTime,
        endTime: s.endTime,
        room: s.room,
      }));

  // The complete (or, with `codes`, partial) set of picks of one cohort group, by course code.
  function picksFor(major, semester, groupNumber, codes) {
    const wanted = cohortCourses(major, semester, catalogue)
      .map((c) => c.code)
      .filter((code) => !codes || codes.includes(code));
    return wanted.map((code) => ({
      code,
      slots: slotsOf(code, groupNumber).map(({ slotId, week }) => ({ slotId, week })),
    }));
  }

  return { offerings, picksFor, groupsOf, slotsOf };
}
