import { HOURS_PER_SESSION, SLOT_TYPE_VALUES } from '../config/constants.js';

// Pure REQ-028 rules (no database), shared by the service and the tests.

const HOUR_FIELDS = { lecture: 'lectureHours', tutorial: 'tutorialHours', lab: 'labHours' };
const KIND_LABELS = { weekly: 'weekly', alternating: 'every-other-week' };

// The only place that reads the catalogue hour fields, so a rename in REQ-018 is a one-line change.
export function getCourseHours(course) {
  const hours = {};
  for (const type of SLOT_TYPE_VALUES) {
    const value = course?.[HOUR_FIELDS[type]];
    if (typeof value !== 'number') return null;
    hours[type] = value;
  }
  return hours;
}

// Even hours become weekly sessions; a leftover odd hour becomes one session held every other week.
export function sessionPlan(hours) {
  if (!hours) return null;
  return Object.fromEntries(
    SLOT_TYPE_VALUES.map((type) => [
      type,
      {
        weekly: Math.floor(hours[type] / HOURS_PER_SESSION),
        alternating: hours[type] % HOURS_PER_SESSION,
      },
    ]),
  );
}

export function timesOverlap(a, b) {
  return a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
}

// Overlapping picks clash, unless both are every-other-week sessions of the same type
// (lecture with lecture, tutorial with tutorial, lab with lab) held in different weeks.
export function picksClash(a, b) {
  if (!timesOverlap(a.slot, b.slot)) return false;
  const alternatingPartners = a.week && b.week && a.week !== b.week && a.slot.type === b.slot.type;
  return !alternatingPartners;
}

export function describeSlot(courseCode, slot) {
  return `${courseCode} ${slot.type} (${slot.day} ${slot.startTime}-${slot.endTime})`;
}

function sessions(count, kind, type) {
  return `${count} ${KIND_LABELS[kind]} ${type}${count === 1 ? '' : 's'}`;
}

// courses: the Coordinator's picks [{ offering, slots: [{ slotId, week? }] }].
// offerings: the published offerings of the cohort, with `course` populated.
// requireComplete: true when publishing; a draft may be partial but never wrong.
// groupNumber: optional; when a number, every picked slot must belong to that study group.
// Returns a list of readable problems (empty = valid).
export function validateTemplate({ courses, offerings, requireComplete, groupNumber }) {
  const issues = [];
  const offeringsById = new Map(offerings.map((o) => [String(o._id), o]));
  const usedOfferings = new Set();
  const usedSlots = new Set();
  const placed = [];

  for (const entry of courses) {
    const offering = offeringsById.get(String(entry.offering));
    if (!offering) {
      issues.push(
        `Offering ${entry.offering} is not a published offering for this term, major and semester`,
      );
      continue;
    }
    const code = offering.course?.code ?? 'Unknown course';
    if (usedOfferings.has(String(offering._id))) {
      issues.push(`${code} is listed more than once`);
      continue;
    }
    usedOfferings.add(String(offering._id));

    const slotsById = new Map(offering.slots.map((s) => [String(s._id), s]));
    const counts = Object.fromEntries(
      SLOT_TYPE_VALUES.map((type) => [type, { weekly: 0, alternating: 0 }]),
    );
    for (const pick of entry.slots) {
      const slot = slotsById.get(String(pick.slotId));
      if (!slot) {
        issues.push(`${code}: slot ${pick.slotId} does not belong to this offering`);
        continue;
      }
      if (usedSlots.has(String(pick.slotId))) {
        issues.push(`${describeSlot(code, slot)} is picked more than once`);
        continue;
      }
      usedSlots.add(String(pick.slotId));
      if (typeof groupNumber === 'number' && slot.groupNumber !== groupNumber) {
        issues.push(
          `${describeSlot(code, slot)} is group ${slot.groupNumber}, but this template is for group ${groupNumber}`,
        );
      }
      counts[slot.type][pick.week ? 'alternating' : 'weekly'] += 1;
      placed.push({ label: describeSlot(code, slot), slot, week: pick.week });
    }

    const plan = sessionPlan(getCourseHours(offering.course));
    if (!plan) {
      if (requireComplete) {
        issues.push(`${code}: lecture, tutorial and lab hours are missing in the course catalogue`);
      }
      continue;
    }
    for (const type of SLOT_TYPE_VALUES) {
      for (const kind of ['weekly', 'alternating']) {
        const have = counts[type][kind];
        const need = plan[type][kind];
        if (have > need) {
          issues.push(`${code}: ${sessions(have, kind, type)} picked but ${need} needed`);
        } else if (requireComplete && have < need) {
          issues.push(`${code}: ${sessions(need - have, kind, type)} still needed`);
        }
      }
    }
  }

  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      if (picksClash(placed[i], placed[j])) {
        issues.push(`${placed[i].label} clashes with ${placed[j].label}`);
      }
    }
  }

  if (requireComplete) {
    if (offerings.length === 0) {
      issues.push('There are no published offerings for this term, major and semester');
    }
    for (const offering of offerings) {
      if (!usedOfferings.has(String(offering._id))) {
        issues.push(`${offering.course?.code ?? 'A course'} is missing from the template`);
      }
    }
  }

  return issues;
}
