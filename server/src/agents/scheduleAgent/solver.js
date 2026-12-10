import { SLOT_TYPES, sessionsClash } from './schedule.js';
import { compareScores, lowerBound, scoreSessions } from './preferences.js';

// Exact slot search for the schedule agent: picks every required lecture, tutorial and lab of each course, only
// slots with free seats, with no clash, and the best match to the student's ranked preferences. Plain code, so the
// result is always legal and the same every time. Pure: no database, no AI.
//
// A course input: { code, offeringId, needs, slots: [{ id, type, groupNumber, day, startTime, endTime, room,
//   remaining }], heldSlotIds?: Set, fixedPicks?: [{ slotId, week }] }
// heldSlotIds: slots this draft already holds a seat in (usable even when they look full: the count includes the
//   student's own seat).
// heldPicks: those same seats as picks; when every other slot of a type is full they are the course's option, so a
//   course the student already holds a seat in is never reported as full.
// fixedPicks: slots the advisor already chose, kept as they are.

const MAX_OPTIONS_PER_TYPE = 300;
const MAX_OPTIONS_PER_COURSE = 400;

// Every way to choose k items from a list (stops early when there are too many).
function combinations(items, k, limit = MAX_OPTIONS_PER_TYPE * 4) {
  if (k === 0) return [[]];
  const out = [];
  const pick = (start, combo) => {
    if (out.length >= limit) return;
    if (combo.length === k) {
      out.push([...combo]);
      return;
    }
    for (let i = start; i < items.length; i += 1) {
      combo.push(items[i]);
      pick(i + 1, combo);
      combo.pop();
    }
  };
  pick(0, []);
  return out;
}

// Week A / week B choices for n every-other-week sessions.
function weekChoices(n) {
  let out = [[]];
  for (let i = 0; i < n; i += 1)
    out = out.flatMap((weeks) => [
      [...weeks, 'A'],
      [...weeks, 'B'],
    ]);
  return out;
}

const clashFree = (sessions) =>
  sessions.every((a, i) => sessions.slice(i + 1).every((b) => !sessionsClash(a, b)));

// A slot of a course as a session of the schedule.
const toSession = (course, slot, week) => ({
  courseCode: course.code,
  offeringId: course.offeringId,
  slotId: slot.id,
  type: slot.type,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
  week: week ?? null,
});

// Why a course has no possible set of slots for one type.
function typeProblem(course, type, need) {
  const ofType = course.slots.filter((s) => s.type === type);
  const wanted = need.weekly + need.alternating;
  if (ofType.length < wanted) {
    return {
      code: 'NO_SLOTS',
      message: `${course.code} needs ${wanted} ${type} slot${wanted === 1 ? '' : 's'} but its offering has ${ofType.length}`,
    };
  }
  const open = ofType.filter((s) => s.remaining > 0 || course.heldSlotIds?.has(s.id));
  if (open.length < wanted) {
    return { code: 'NO_CAPACITY', message: `Every ${type} slot of ${course.code} is full` };
  }
  return {
    code: 'CLASH_WITHIN',
    message: `The ${type} slots of ${course.code} overlap each other`,
  };
}

// The sessions of a list of picks ({ slotId, week }) of this course.
function picksToSessions(course, picks) {
  const byId = new Map(course.slots.map((s) => [s.id, s]));
  return picks
    .map((p) => (byId.has(p.slotId) ? toSession(course, byId.get(p.slotId), p.week) : null))
    .filter(Boolean);
}

// Every legal set of slots for one course on its own: { options: [[session...]], problem }.
export function courseOptions(course) {
  if (course.fixedPicks?.length) return { options: [picksToSessions(course, course.fixedPicks)] };
  const result = planOptions(course);
  // A slot type is full, but the student already holds seats in this course: those seats stay theirs.
  if (result.problem?.code === 'NO_CAPACITY' && course.heldPicks?.length) {
    const options = heldSeatsOptions(course);
    if (options.length) return { options };
  }
  return result;
}

// The ways to take one slot type: every clash-free choice of `need` slots among its free (or already held) slots.
function typeOptionsFor(course, type, need) {
  const usable = course.slots.filter(
    (s) => s.type === type && (s.remaining > 0 || course.heldSlotIds?.has(s.id)),
  );
  const typeOptions = [];
  for (const weekly of combinations(usable, need.weekly)) {
    const rest = usable.filter((s) => !weekly.includes(s));
    for (const alternating of combinations(rest, need.alternating)) {
      for (const weeks of weekChoices(alternating.length)) {
        const sessions = [
          ...weekly.map((s) => toSession(course, s, null)),
          ...alternating.map((s, i) => toSession(course, s, weeks[i])),
        ];
        if (clashFree(sessions)) typeOptions.push(sessions);
        if (typeOptions.length >= MAX_OPTIONS_PER_TYPE) return typeOptions;
      }
    }
  }
  return typeOptions;
}

// Every clash-free way to add one of `typeOptions` to one of `options` (at most MAX_OPTIONS_PER_COURSE).
function combine(options, typeOptions) {
  const next = [];
  for (const base of options) {
    for (const add of typeOptions) {
      const combined = [...base, ...add];
      if (clashFree(combined)) next.push(combined);
      if (next.length >= MAX_OPTIONS_PER_COURSE) return next;
    }
  }
  return next;
}

// The fallback when a slot type of the course is full: the seats the student already holds are kept as they are, and
// every type the student holds no seat in is still planned from its free slots (clash-free with the held seats). A
// type that is full too stays without a slot. [] when the held seats themselves cannot be used.
function heldSeatsOptions(course) {
  const held = picksToSessions(course, course.heldPicks);
  if (!held.length || !clashFree(held)) return [];
  const heldTypes = new Set(held.map((s) => s.type));
  let options = [held];
  for (const type of SLOT_TYPES) {
    if (heldTypes.has(type)) continue;
    const need = course.needs?.[type] ?? { weekly: 0, alternating: 0 };
    if (need.weekly + need.alternating === 0) continue;
    const next = combine(options, typeOptionsFor(course, type, need));
    if (next.length) options = next;
  }
  return options;
}

// Every legal set of slots for one course, planned from its free (or already held) slots.
function planOptions(course) {
  if (!course.needs) {
    return {
      options: [],
      problem: {
        code: 'NO_HOURS',
        message: `${course.code} has no lecture, tutorial and lab hours in the catalogue`,
      },
    };
  }
  let options = [[]];
  for (const type of SLOT_TYPES) {
    const need = course.needs[type] ?? { weekly: 0, alternating: 0 };
    if (need.weekly + need.alternating === 0) continue;
    const typeOptions = typeOptionsFor(course, type, need);
    if (!typeOptions.length) return { options: [], problem: typeProblem(course, type, need) };
    const next = combine(options, typeOptions);
    if (!next.length) {
      return {
        options: [],
        problem: {
          code: 'CLASH_WITHIN',
          message: `The sessions of ${course.code} always overlap each other`,
        },
      };
    }
    options = next;
  }
  return { options };
}

// True when any session of the option overlaps a session already chosen.
const overlapsAny = (option, sessions) =>
  option.some((s) => sessions.some((t) => sessionsClash(s, t)));

// When no schedule exists, which courses cannot go together (the first pair found), so the advisor hears why.
function explainNoFit(prepared, fixedSessions) {
  for (const p of prepared) {
    if (p.options.every((o) => overlapsAny(o, fixedSessions))) {
      return [
        {
          courseCode: p.course.code,
          code: 'CLASH',
          message: `Every set of ${p.course.code} slots clashes with slots already in the draft`,
        },
      ];
    }
  }
  for (let i = 0; i < prepared.length; i += 1) {
    for (let j = i + 1; j < prepared.length; j += 1) {
      const a = prepared[i];
      const b = prepared[j];
      const together = a.options.some(
        (x) =>
          !overlapsAny(x, fixedSessions) &&
          b.options.some((y) => !overlapsAny(y, [...fixedSessions, ...x])),
      );
      if (!together) {
        return [
          {
            courseCode: b.course.code,
            code: 'CLASH',
            message: `${a.course.code} and ${b.course.code} cannot both be scheduled: every combination of their open slots overlaps`,
          },
        ];
      }
    }
  }
  return [
    { code: 'CLASH', message: 'These courses cannot all be scheduled together without a clash' },
  ];
}

/**
 * Finds the best legal set of slots for all the courses together.
 * Returns { feasible: true, sessions, byCourse, score, complete } or { feasible: false, problems }.
 * `firstOnly` stops at the first legal schedule (a quick "does it fit?" check).
 * `complete` is false when the time budget ended the search early (the schedule is still legal, maybe not the best).
 */
export function solve({
  courses,
  preferences = [],
  fixedSessions = [],
  firstOnly = false,
  timeBudgetMs = 400,
}) {
  const prepared = courses.map((course) => ({ course, ...courseOptions(course) }));
  const impossible = prepared.filter((p) => !p.options.length);
  if (impossible.length) {
    return {
      feasible: false,
      problems: impossible.map((p) => ({ courseCode: p.course.code, ...p.problem })),
    };
  }

  // Fewest choices first; inside a course, the choices that suit the preferences best first.
  const order = [...prepared].sort((a, b) => a.options.length - b.options.length);
  for (const p of order) {
    p.options = p.options
      .map((option) => ({ option, score: scoreSessions(preferences, option) }))
      .sort((x, y) => compareScores(x.score, y.score))
      .map((x) => x.option);
  }

  const started = Date.now();
  const sessions = [...fixedSessions];
  const chosen = [];
  let best = null;
  let bestScore = null;
  let stopped = false;

  const visit = (index) => {
    if (stopped) return;
    if (Date.now() - started > timeBudgetMs) {
      stopped = true;
      return;
    }
    if (bestScore && compareScores(lowerBound(preferences, sessions), bestScore) > 0) return;
    if (index === order.length) {
      const score = scoreSessions(preferences, sessions);
      if (!best || compareScores(score, bestScore) < 0) {
        best = chosen.map((c) => ({ ...c }));
        bestScore = score;
      }
      return;
    }
    for (const option of order[index].options) {
      if (overlapsAny(option, sessions)) continue;
      chosen.push({ code: order[index].course.code, sessions: option });
      sessions.push(...option);
      visit(index + 1);
      sessions.splice(sessions.length - option.length, option.length);
      chosen.pop();
      if (stopped || (firstOnly && best)) return;
    }
  };
  visit(0);

  if (!best) {
    return stopped
      ? {
          feasible: false,
          problems: [
            {
              code: 'SEARCH_LIMIT',
              message: 'The search ran out of time before finding a schedule',
            },
          ],
        }
      : { feasible: false, problems: explainNoFit(prepared, fixedSessions) };
  }
  const byCourse = new Map(best.map((c) => [c.code, c.sessions]));
  return {
    feasible: true,
    sessions: best.flatMap((c) => c.sessions),
    byCourse,
    score: bestScore,
    complete: !stopped,
  };
}
