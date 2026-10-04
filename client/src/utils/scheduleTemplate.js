import { SLOT_TYPES } from './constants';

// Live helpers for the REQ-028 template page. The server repeats every rule on save.
// `options` comes from GET /schedule-templates/options; `picks` maps slotId -> 'weekly' | 'A' | 'B'.

export const KIND_LABELS = { weekly: 'weekly', alternating: 'every other week' };

const weekOf = (mode) => (mode === 'weekly' ? undefined : mode);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const slotLabel = (courseCode, slot) =>
  `${courseCode} ${slot.type} (${slot.day} ${slot.startTime}-${slot.endTime})`;

const overlap = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

// Two every-other-week sessions in different weeks never meet, so they may share a time.
const picksClash = (a, b) => overlap(a.slot, b.slot) && !(a.week && b.week && a.week !== b.week);

export function placedSessions(options, picks) {
  const placed = [];
  for (const course of options) {
    for (const slot of course.slots) {
      const mode = picks[slot._id];
      if (mode) placed.push({ courseCode: course.courseCode, slot, week: weekOf(mode) });
    }
  }
  return placed;
}

// The first placed session this slot would clash with if used in `mode`, or null.
export function findClash(slot, mode, placed) {
  const candidate = { slot, week: weekOf(mode) };
  return placed.find((p) => p.slot._id !== slot._id && picksClash(candidate, p)) ?? null;
}

export function courseProgress(course, picks) {
  const progress = Object.fromEntries(SLOT_TYPES.map((t) => [t, { weekly: 0, alternating: 0 }]));
  for (const slot of course.slots) {
    const mode = picks[slot._id];
    if (mode) progress[slot.type][mode === 'weekly' ? 'weekly' : 'alternating'] += 1;
  }
  return progress;
}

export function needsAlternating(course) {
  return Boolean(course.plan) && SLOT_TYPES.some((t) => course.plan[t].alternating > 0);
}

export function clashList(options, picks) {
  const placed = placedSessions(options, picks);
  const clashes = [];
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      if (picksClash(placed[i], placed[j])) {
        clashes.push(
          `${slotLabel(placed[i].courseCode, placed[i].slot)} clashes with ${slotLabel(placed[j].courseCode, placed[j].slot)}`,
        );
      }
    }
  }
  return clashes;
}

// Everything that still blocks publishing (empty = ready to publish).
export function remainingWork(options, picks) {
  const notes = [];
  for (const course of options) {
    if (!course.plan) {
      notes.push(`${course.courseCode}: hours missing in the course catalogue`);
      continue;
    }
    const progress = courseProgress(course, picks);
    for (const type of SLOT_TYPES) {
      for (const kind of ['weekly', 'alternating']) {
        const have = progress[type][kind];
        const need = course.plan[type][kind];
        const label = `${KIND_LABELS[kind]} ${type}`;
        if (have < need)
          notes.push(`${course.courseCode}: ${plural(need - have, label)} still needed`);
        if (have > need) notes.push(`${course.courseCode}: ${plural(have - need, label)} too many`);
      }
    }
  }
  return [...notes, ...clashList(options, picks)];
}

// Other courses whose every-other-week session can share a time with this one (week A / week B).
export function partnerSuggestions(course, options, picks) {
  const openTypes = (c) => {
    if (!c.plan) return [];
    const progress = courseProgress(c, picks);
    return SLOT_TYPES.filter((t) => progress[t].alternating < c.plan[t].alternating);
  };
  const placed = placedSessions(options, picks);
  const myTypes = openTypes(course);
  const suggestions = [];
  for (const partner of options) {
    if (partner.offeringId === course.offeringId) continue;
    const partnerTypes = openTypes(partner);
    for (const mine of course.slots) {
      if (!myTypes.includes(mine.type) || picks[mine._id]) continue;
      for (const theirs of partner.slots) {
        if (!partnerTypes.includes(theirs.type) || picks[theirs._id] || !overlap(mine, theirs)) {
          continue;
        }
        if (findClash(mine, 'A', placed) || findClash(theirs, 'B', placed)) continue;
        suggestions.push({ mine, partner, theirs });
      }
    }
  }
  return suggestions;
}

export function toRequestCourses(options, picks) {
  return options
    .map((course) => ({
      offering: course.offeringId,
      slots: course.slots
        .filter((s) => picks[s._id])
        .map((s) =>
          picks[s._id] === 'weekly' ? { slotId: s._id } : { slotId: s._id, week: picks[s._id] },
        ),
    }))
    .filter((c) => c.slots.length > 0);
}
