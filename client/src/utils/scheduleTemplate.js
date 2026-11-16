import { SLOT_TYPES } from './constants';

// Live helpers for the REQ-028 / REQ-029 template editor. The server repeats every rule on save.
// `options` comes from GET /schedule-templates/options; `picks` maps slotId -> 'weekly' | 'A' | 'B'.

export const KIND_LABELS = { weekly: 'weekly', alternating: 'every other week' };

// The templates list for one term (the term is kept in the URL), so the create and edit pages return to it.
export const templatesListPath = (term) =>
  term ? `/schedule-templates?term=${encodeURIComponent(term)}` : '/schedule-templates';

// The create page for one term; the term is read from the URL there.
export const newTemplatePath = (term) =>
  term ? `/schedule-templates/new?term=${encodeURIComponent(term)}` : '/schedule-templates/new';

const weekOf = (mode) => (mode === 'weekly' ? undefined : mode);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Keeps only the slots of one study group in every course. Courses without a slot in that group
// stay in the list (with an empty `slots`) because their sessions are still needed. Every other
// helper in this file must receive the result, so the numbers stay consistent.
export const keepGroupSlots = (options, groupNumber) =>
  options.map((course) => ({
    ...course,
    slots: course.slots.filter((slot) => Number(slot.groupNumber) === Number(groupNumber)),
  }));

export const slotLabel = (courseCode, slot) =>
  `${courseCode} ${slot.type} (${slot.day} ${slot.startTime}-${slot.endTime})`;

const overlap = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

// Two every-other-week sessions of the SAME type (lecture with lecture, tutorial with tutorial,
// lab with lab) in different weeks never meet, so they may share a time. Any other overlap,
// including alternating sessions of different types, is a clash. Mirrors the server rule.
const picksClash = (a, b) =>
  overlap(a.slot, b.slot) &&
  !(a.week && b.week && a.week !== b.week && a.slot.type === b.slot.type);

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

// Modes ('weekly' | 'A' | 'B') this slot may still be given. A mode is allowed while the OTHER
// picked slots of the same course, type and kind are fewer than the plan needs. Courses without
// a plan are not limited. The server still validates every rule on save.
export function availableModes(course, slot, picks) {
  const all = ['weekly', 'A', 'B'];
  if (!course.plan) return all;
  const quota = course.plan[slot.type];
  const used = { weekly: 0, alternating: 0 };
  for (const other of course.slots) {
    const mode = picks[other._id];
    if (mode && other._id !== slot._id && other.type === slot.type) {
      used[mode === 'weekly' ? 'weekly' : 'alternating'] += 1;
    }
  }
  return all.filter((m) => {
    const kind = m === 'weekly' ? 'weekly' : 'alternating';
    return used[kind] < quota[kind];
  });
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

// Session kinds where a course has more picks than its plan allows. The server rejects these
// even for drafts. Returns [{ courseCode, type, kind, extra }] (empty = nothing over-picked).
export function overPickedSessions(options, picks) {
  const extras = [];
  for (const course of options) {
    if (!course.plan) continue;
    const progress = courseProgress(course, picks);
    for (const type of SLOT_TYPES) {
      for (const kind of ['weekly', 'alternating']) {
        const extra = progress[type][kind] - course.plan[type][kind];
        if (extra > 0) extras.push({ courseCode: course.courseCode, type, kind, extra });
      }
    }
  }
  return extras;
}

// REQ-029: turns a saved template into editor picks for the current options. Picks whose
// offering or slot is no longer offered (for example an unpublished offering, REQ-027) are left
// out and described in `dropped` so the Coordinator is told instead of losing them silently.
export function picksFromTemplate(template, options) {
  const byOffering = new Map(options.map((c) => [String(c.offeringId), c]));
  const picks = {};
  const dropped = [];
  for (const entry of template.courses ?? []) {
    const offeringId = String(entry.offering?._id ?? entry.offering);
    const saved = entry.slots?.length
      ? entry.slots
      : (entry.slotIds ?? []).map((slotId) => ({ slotId, week: null }));
    const course = byOffering.get(offeringId);
    if (!course) {
      const code = entry.courseCode;
      dropped.push(
        `${code ?? `A course (offering ${offeringId})`}: ${plural(saved.length, 'picked session')}, its offering is no longer published for this major and semester`,
      );
      continue;
    }
    const slotIds = new Set(course.slots.map((s) => String(s._id)));
    let missing = 0;
    for (const { slotId, week } of saved) {
      const id = String(slotId);
      if (slotIds.has(id)) picks[id] = week === 'A' || week === 'B' ? week : 'weekly';
      else missing += 1;
    }
    if (missing > 0) {
      dropped.push(
        `${course.courseCode}: ${plural(missing, 'picked session')} no longer in the offering`,
      );
    }
  }
  return { picks, dropped };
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

// Which of the offered modes of an unpicked slot the user can choose right now. `usable` modes
// fit the quota and do not clash; `clash` is the first placed session blocking an available mode
// (null when nothing blocks). `blocked` lists the available modes that clash.
export function slotUsability(course, slot, picks, placed, offeredModes) {
  const open = availableModes(course, slot, picks);
  const usable = [];
  const blocked = [];
  let clash = null;
  for (const m of offeredModes) {
    if (!open.includes(m)) continue;
    const found = findClash(slot, m, placed);
    if (found) {
      blocked.push(m);
      clash ??= found;
    } else usable.push(m);
  }
  return { usable, blocked, clash };
}

// Suggestions for pairing this course's every-other-week session with another course's, in
// opposite weeks at the same time. Partners are always the same session type (lecture with
// lecture, tutorial with tutorial, lab with lab), matching the clash rule. Each suggestion is
// { key, partner, anchor, sets: [{ courseCode, slot, week }] }: `sets` are the ONLY picks to
// apply (always unplaced slots); `anchor` is the already placed session it shares a time with
// ({ courseCode, slot, week }) or null when both are new.
export function partnerSuggestions(course, options, picks) {
  const openTypes = (c) => {
    if (!c.plan) return [];
    const progress = courseProgress(c, picks);
    return SLOT_TYPES.filter((t) => progress[t].alternating < c.plan[t].alternating);
  };
  const placedAlt = (c) => c.slots.filter((s) => picks[s._id] === 'A' || picks[s._id] === 'B');
  const opposite = (week) => (week === 'A' ? 'B' : 'A');
  const placed = placedSessions(options, picks);
  // Placed sessions without the intended shared one.
  const without = (slot) => placed.filter((p) => p.slot._id !== slot._id);
  const myTypes = openTypes(course);
  const found = new Map();
  const add = (partner, anchor, sets) => {
    const key = sets.map((s) => `${s.slot._id}${s.week}`).join('-');
    if (!found.has(key)) found.set(key, { key, partner, anchor, sets });
  };
  const fits = (slot, week, ignored) => !findClash(slot, week, without(ignored));

  for (const partner of options) {
    if (partner.offeringId === course.offeringId) continue;
    const partnerTypes = openTypes(partner);
    const unpicked = (c, types) => c.slots.filter((s) => types.includes(s.type) && !picks[s._id]);

    // 1. Both open: mine Week A, theirs Week B.
    for (const mine of unpicked(course, myTypes)) {
      for (const theirs of unpicked(partner, partnerTypes)) {
        if (mine.type !== theirs.type || !overlap(mine, theirs)) continue;
        if (findClash(mine, 'A', placed) || findClash(theirs, 'B', placed)) continue;
        add(partner, null, [
          { courseCode: course.courseCode, slot: mine, week: 'A' },
          { courseCode: partner.courseCode, slot: theirs, week: 'B' },
        ]);
      }
    }

    // 2. The partner already placed its session: this course takes the opposite week.
    for (const sp of placedAlt(partner)) {
      for (const mine of unpicked(course, myTypes)) {
        const week = opposite(picks[sp._id]);
        if (mine.type === sp.type && overlap(mine, sp) && fits(mine, week, sp)) {
          add(partner, { courseCode: partner.courseCode, slot: sp, week: picks[sp._id] }, [
            { courseCode: course.courseCode, slot: mine, week },
          ]);
        }
      }
    }

    // 3. This course already placed its session: the partner takes the opposite week.
    for (const sc of placedAlt(course)) {
      for (const theirs of unpicked(partner, partnerTypes)) {
        const week = opposite(picks[sc._id]);
        if (theirs.type === sc.type && overlap(theirs, sc) && fits(theirs, week, sc)) {
          add(partner, { courseCode: course.courseCode, slot: sc, week: picks[sc._id] }, [
            { courseCode: partner.courseCode, slot: theirs, week },
          ]);
        }
      }
    }
  }
  return [...found.values()];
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
