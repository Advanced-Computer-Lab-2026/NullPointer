import { EXTRA_HOURS_DECISION } from '../../config/constants.js';
import { isForMajor } from '../../services/eligibleCourses.service.js';
import { SLOT_TYPES, hoursOf, keyOf, needsOf } from './schedule.js';
import { solve } from './solver.js';

// The legality checks the schedule agent uses to answer "can the student take X?" and "can I swap X for Y?". Each
// rule names the requirement it comes from, so the advisor sees which rule a course breaks. The checks repeat the
// project's own rules (eligibleCourses.service, advisingCourses.service, draft validation); the agent never decides
// legality on its own. Pure: no database, no AI.

// The most hours the schedule may hold: the allowance plus approved extra hours (REQ-063). A semester without an
// allowance (REQ-059: semesters 1 and 2) is capped at the 34-hour maximum, so a proposal stays reasonable.
export function capOf(facts) {
  const { allowance, approvedExtra, maximum } = facts.hours;
  return allowance === null ? maximum : allowance + approvedExtra;
}

// The course codes already in the draft (with or without slots), each once.
export function draftCodes(facts) {
  const s = facts.schedule;
  if (!s) return [];
  const codes = new Map();
  for (const code of [
    ...s.mandatoryCourses,
    ...s.addedCourses,
    ...s.entries.map((e) => e.courseCode),
  ]) {
    if (code) codes.set(keyOf(code), facts.catalogue.get(keyOf(code))?.code ?? code);
  }
  return [...codes.values()];
}

// The mandatory courses (failed or unattended, no approved removal) split into offered this term and not offered.
export function mandatorySplit(facts) {
  const offered = [];
  const notOffered = [];
  for (const c of facts.mandatory.candidates) {
    (facts.offeringsByCode.has(keyOf(c.courseCode)) ? offered : notOffered).push(c);
  }
  return { offered, notOffered };
}

// True when the course is mandatory for the student this term (failed or unattended, no approved removal).
export const isMandatory = (facts, code) =>
  facts.mandatory.candidates.some((c) => keyOf(c.courseCode) === keyOf(code));

// True when the course was mandatory but its mandatory-course removal was approved (REQ-069). Such a course is NOT
// mandatory: the approval took it out of this term's schedule, so the agent only puts it back when the advisor asks.
export const isRemovalApproved = (facts, code) =>
  facts.mandatory.removed.some((c) => keyOf(c.courseCode) === keyOf(code));

// The approved extra-hours request (still counting) that names this course, if any.
export const extraHoursRequestFor = (facts, code) =>
  facts.extraHours.find((r) => r.counts && r.courses.some((c) => keyOf(c.code) === keyOf(code))) ??
  null;

// The draft's picks of this offering whose seats the student already holds (REQ-076: a saved draft holds one seat in
// every slot it lists once `seatsHeld` is true). Saving the same slot again takes no new seat, so a slot the student
// already holds is never "full" for them, even when its count (which includes their own seat) is at the maximum.
// Without `seatsHeld` (a draft saved before REQ-076) no seat is held yet: its first save takes every seat.
export function ownSeats(facts, offeringId) {
  const s = facts.schedule;
  if (!s?.seatsHeld) return [];
  return (s.entries ?? []).filter((e) => e.offeringId === offeringId);
}

/**
 * The solver input of a course: its offering's slots, the sessions it needs, and the draft's slots for it.
 * The draft's slots are kept as they are when they already cover every session the course needs; otherwise the
 * course is planned again, still allowed to use the seats the student already holds (heldSlotIds), and falling back to
 * exactly those seats when every other slot is full (heldPicks).
 */
export function courseInput(facts, code) {
  const key = keyOf(code);
  const course = facts.catalogue.get(key);
  const offering = facts.offeringsByCode.get(key);
  if (!course || !offering) return null;
  const held = (facts.schedule?.entries ?? []).filter((e) => e.offeringId === offering.offeringId);
  const own = ownSeats(facts, offering.offeringId);
  const needs = needsOf(course);
  const input = {
    code: course.code,
    offeringId: offering.offeringId,
    needs,
    slots: offering.slots,
    heldSlotIds: new Set(own.map((e) => e.slotId)),
    heldPicks: own.map((e) => ({ slotId: e.slotId, week: e.week })),
  };
  // picks of a draft that holds no seats yet are kept only while each still has a free seat
  const seatFor = (e) =>
    input.heldSlotIds.has(e.slotId) ||
    (offering.slots.find((s) => s.id === e.slotId)?.remaining ?? 0) > 0;
  if (held.length && needs && held.every(seatFor)) {
    const slotById = new Map(offering.slots.map((s) => [s.id, s]));
    const complete = SLOT_TYPES.every((type) => {
      const picks = held.filter((e) => slotById.get(e.slotId)?.type === type);
      const need = needs[type] ?? { weekly: 0, alternating: 0 };
      return (
        picks.filter((p) => !p.week).length === need.weekly &&
        picks.filter((p) => p.week).length === need.alternating
      );
    });
    if (complete) input.fixedPicks = held.map((e) => ({ slotId: e.slotId, week: e.week }));
  }
  return input;
}

const rule = (code, ref, message) => ({ rule: code, ref, message });

/**
 * Whether the course may be in this student's schedule this term at all (before hours and slots).
 * { code, name, creditHours, type, known, legal, mandatory, violations: [{ rule, ref, message }], notes: [] }
 */
export function checkCourse(facts, code) {
  const key = keyOf(code);
  const course = facts.catalogue.get(key);
  if (!course) {
    return {
      code,
      known: false,
      legal: false,
      mandatory: false,
      violations: [rule('UNKNOWN_COURSE', 'REQ-019', `${code} is not in the course catalogue`)],
      notes: [],
    };
  }
  const violations = [];
  const notes = [];
  const mandatory = isMandatory(facts, course.code);

  if (facts.history.passed.has(key)) {
    violations.push(rule('ALREADY_PASSED', 'REQ-070', `The student already passed ${course.code}`));
  }
  if (facts.history.current.has(key)) {
    violations.push(rule('TAKING_NOW', 'REQ-070', `The student is taking ${course.code} now`));
  }
  const missing = (course.prerequisites ?? []).filter((p) => !facts.history.passed.has(keyOf(p)));
  if (missing.length) {
    violations.push(
      rule(
        'PREREQUISITE',
        'REQ-070, REQ-079',
        `${course.code} needs ${missing.join(', ')}, which the student has not passed`,
      ),
    );
  }
  if (!isForMajor(course, facts.raw.student)) {
    violations.push(
      rule(
        'MAJOR',
        'REQ-070',
        `${course.code} is not part of the student's major (${facts.student.major})`,
      ),
    );
  }
  if (!(course.offeringSeasons ?? []).includes(facts.term.season)) {
    const seasons = (course.offeringSeasons ?? []).join(' and ') || 'no season';
    violations.push(
      rule(
        'SEASON',
        'REQ-070',
        `${course.code} is offered in ${seasons}, not in ${facts.term.season}`,
      ),
    );
  }
  if (!facts.offeringsByCode.has(key)) {
    violations.push(
      rule(
        'NOT_OFFERED',
        'REQ-070',
        `${course.code} has no published offering in ${facts.term.label}`,
      ),
    );
  }
  if (facts.bachelor && !facts.bachelor.allowedCodes.some((c) => keyOf(c) === key)) {
    violations.push(
      rule(
        'BACHELOR_TERM',
        'REQ-060',
        `This is the student's bachelor term: only the bachelor project's approved courses can be taken`,
      ),
    );
  }
  if (mandatory) {
    const c = facts.mandatory.candidates.find((m) => keyOf(m.courseCode) === key);
    notes.push(
      `${course.code} is mandatory (${c.reason}) and must be taken before other courses (REQ-061, REQ-063)`,
    );
  }
  if (facts.mandatory.removed.some((m) => keyOf(m.courseCode) === key)) {
    notes.push(
      `${course.code} was failed, but its mandatory-course removal was approved (REQ-069)`,
    );
  }
  const request = extraHoursRequestFor(facts, course.code);
  if (request) {
    notes.push(
      `${course.code} is in an approved extra-hours request${request.paymentPending ? ' whose payment choice is still pending' : ''}`,
    );
  }
  return {
    code: course.code,
    name: course.name,
    creditHours: course.creditHours ?? 0,
    type: course.type,
    known: true,
    legal: violations.length === 0,
    mandatory,
    violations,
    notes,
  };
}

/**
 * Whether the student can request extra hours to reach `totalHours` (REQ-083), and why not.
 * { possible, reasons, pending }
 */
export function extraHoursOptions(facts, totalHours) {
  const reasons = [];
  if (facts.bachelor) {
    reasons.push(
      "In the bachelor term the extra courses go through the bachelor project's extra-hours request (REQ-060)",
    );
  }
  const { allowance, approvedExtra, maximum, extraLimit } = facts.hours;
  if (facts.student.onProbation)
    reasons.push('Students on probation cannot receive extra hours (REQ-059, REQ-083)');
  if (totalHours > maximum)
    reasons.push(`No student may take more than ${maximum} hours (REQ-083)`);
  if (allowance !== null && extraLimit !== null && totalHours - allowance > extraLimit) {
    reasons.push(
      `The student does not graduate within a year, so at most ${extraLimit} hours above the allowance are possible (REQ-083)`,
    );
  }
  const pending = facts.extraHours.filter((r) => r.status === EXTRA_HOURS_DECISION.PENDING);
  return {
    possible: reasons.length === 0,
    reasons,
    neededHours: allowance === null ? 0 : Math.max(0, totalHours - allowance - approvedExtra),
    pending: pending.map((r) => ({
      hours: r.totalHours,
      courses: r.courses.map((c) => c.code),
      since: r.createdAt,
    })),
  };
}

// Whether these courses can all be scheduled together (seats, required sessions, no clash).
export function fits(facts, codes) {
  const inputs = codes.map((c) => courseInput(facts, c)).filter(Boolean);
  return solve({ courses: inputs, firstOnly: true, timeBudgetMs: 250 });
}

/**
 * Whether the course can be ADDED to a schedule that holds `codes`: the course rules, then mandatory-first, then the
 * hour limit, then seats and clashes. { ...checkCourse, legal, violations, hoursAfter, cap }
 */
export function checkAdd(facts, code, codes = draftCodes(facts)) {
  const base = checkCourse(facts, code);
  const violations = [...base.violations];
  const notes = [...base.notes];
  const cap = capOf(facts);
  if (codes.some((c) => keyOf(c) === keyOf(code))) {
    notes.push(`${base.code} is already in the schedule`);
  }
  const after = [...codes.filter((c) => keyOf(c) !== keyOf(code)), base.code];
  const hoursAfter = hoursOf(after, facts.catalogue);

  if (base.known && !base.mandatory) {
    const missing = mandatorySplit(facts).offered.filter(
      (m) => !after.some((c) => keyOf(c) === keyOf(m.courseCode)),
    );
    if (missing.length) {
      violations.push(
        rule(
          'MANDATORY_FIRST',
          'REQ-063',
          `Mandatory courses come first: ${missing.map((m) => m.courseCode).join(', ')} must be in the schedule before other courses`,
        ),
      );
    }
  }
  if (base.known && hoursAfter > cap) {
    const options = extraHoursOptions(facts, hoursAfter);
    const how = options.possible
      ? `Request ${options.neededHours} extra hours (REQ-083) or remove another course`
      : `Extra hours are not possible: ${options.reasons.join('; ')}`;
    violations.push(
      rule(
        'CREDIT_HOURS',
        'REQ-063',
        `This makes ${hoursAfter} hours but ${cap} are allowed. ${how}`,
      ),
    );
  }
  if (base.legal) {
    const result = fits(facts, after);
    if (!result.feasible) {
      for (const p of result.problems) violations.push(rule(p.code, 'REQ-076, REQ-079', p.message));
    }
  }
  return { ...base, legal: violations.length === 0, violations, notes, hoursAfter, cap };
}

/**
 * Whether `removeCode` can be replaced by `addCode`. A mandatory course can only leave the schedule after an
 * approved removal (REQ-061, REQ-064).
 */
export function checkSwap(facts, removeCode, addCode, codes = draftCodes(facts)) {
  const removeKey = keyOf(removeCode);
  const violations = [];
  const notes = [];
  const inSchedule = codes.some((c) => keyOf(c) === removeKey);
  if (!inSchedule) notes.push(`${removeCode} is not in the schedule now`);
  if (isMandatory(facts, removeCode)) {
    violations.push(
      rule(
        'MANDATORY_REMOVE',
        'REQ-061, REQ-064',
        `${removeCode} is mandatory: it can only leave the schedule after its mandatory-course removal is approved`,
      ),
    );
  }
  const request = extraHoursRequestFor(facts, removeCode);
  if (request)
    notes.push(
      `${removeCode} is in an approved extra-hours request: those hours were approved for it`,
    );
  const add = checkAdd(
    facts,
    addCode,
    codes.filter((c) => keyOf(c) !== removeKey),
  );
  return {
    remove: removeCode,
    add: add.code,
    legal: violations.length === 0 && add.legal,
    violations: [...violations, ...add.violations],
    notes: [...notes, ...add.notes],
    hoursAfter: add.hoursAfter,
    cap: add.cap,
  };
}
