import { validateDraft } from '../../services/advisingSchedule.service.js';
import { ADVISING_SCHEDULE_STATUS } from '../../config/constants.js';
import { byPriority, preferenceReport } from './preferences.js';
import { rankEligible } from './ranking.js';
import {
  capOf,
  checkAdd,
  courseInput,
  draftCodes,
  extraHoursOptions,
  extraHoursRequestFor,
  isMandatory,
  isRemovalApproved,
  mandatorySplit,
} from './rules.js';
import { describeSession, hoursOf, keyOf } from './schedule.js';
import { plain } from './plain.js';
import { solve } from './solver.js';

// The schedule agent's proposal: the whole "Auto-build draft" flow in plain code, so every proposal is legal.
//   1. keep the courses already in the draft (minus any the advisor asked to drop)
//   2. every mandatory course offered this term (REQ-061, REQ-063); approved removals are already excluded
//   3. if they exceed the allowance plus approved extra hours: stop, the advisor must act (extra hours or a removal)
//   4. the courses of approved extra-hours requests (REQ-083 to 087)
//   5. eligible courses by rank (ranking.js) while hours remain and the slots fit
//   6. the best clash-free slots for the ranked student preferences (solver.js)
//   7. a dry run of the draft editor's own validation (validateDraft, REQ-079) before it is shown
// Every course that is not mandatory goes through the same check (checkAdd: course rules, hours, seats, clashes), so a
// proposal never holds a course the draft editor would refuse. Mandatory courses are placed first.
// Nothing is saved here: apply.js saves a proposal after the advisor confirms it. Pure: no database, no AI.

const STATUS = {
  COMPLETE: 'complete',
  PARTIAL: 'partial',
  NEEDS_ACTION: 'needs_action',
  IMPOSSIBLE: 'impossible',
};

// Placement priority: mandatory first, then the courses of approved extra hours, then the advisor's own requests, and
// last the courses already in the draft that nobody asked for (they give way when hours or slots run short).
const PLACE_ORDER = { mandatory: 0, extra_hours: 1, requested: 2, kept: 3 };
const TIME_BUDGET_MS = 2500; // one overall limit for filling and for alternatives (the slot search has its own)

const KIND_LABEL = {
  kept: 'Kept',
  mandatory: 'Mandatory',
  extra_hours: 'Approved extra hours',
  requested: 'Requested by the advisor',
  eligible: 'Eligible',
};

// What a proposal was built from: the draft's courses, mandatory choice and slots. Applying a proposal refuses when
// the draft is no longer exactly this (the draft's version does not change when only courses change).
export function fingerprint(facts) {
  const s = facts.schedule;
  return {
    exists: Boolean(s),
    codes: draftCodes(facts).map(keyOf).sort(),
    mandatory: (s?.mandatoryCourses ?? []).map(keyOf).sort(),
    slots: (s?.entries ?? []).map((e) => `${e.slotId}:${e.week ?? ''}`).sort(),
  };
}

/**
 * Builds a proposal from the facts (facts.js). Options:
 *   include: course codes the advisor wants in (checked like any course; illegal ones are reported, not added)
 *   exclude: course codes the advisor wants out (a mandatory course cannot be excluded: reported instead)
 *   fillEligible: add eligible courses after the locked ones (default true)
 *   base: course codes to start from instead of the draft (the proposal the advisor is still reviewing)
 */
export function buildProposal(
  facts,
  { include = [], exclude = [], fillEligible = true, base = null } = {},
) {
  const startedAt = Date.now();
  const outOfTime = () => Date.now() - startedAt > TIME_BUDGET_MS;
  const cap = capOf(facts);
  const prefs = byPriority(facts.preferences?.items ?? []);
  const excludeKeys = new Set(exclude.map(keyOf));
  const warnings = [];
  const blockers = [];
  const skipped = [];
  const plan = []; // { code, kind, reason }
  const inPlan = (code) => plan.some((p) => keyOf(p.code) === keyOf(code));
  const planCodes = () => plan.map((p) => p.code);
  const add = (code, kind, reason) => {
    if (!inPlan(code))
      plan.push({ code: facts.catalogue.get(keyOf(code))?.code ?? code, kind, reason });
  };

  // A mandatory course cannot simply be left out (REQ-061, REQ-064).
  for (const code of exclude) {
    if (isMandatory(facts, code)) {
      blockers.push({
        code: 'MANDATORY_REMOVE',
        ref: 'REQ-061, REQ-064',
        message: `${code} is mandatory: it can only leave the schedule after its mandatory-course removal is approved (REQ-064)`,
      });
      excludeKeys.delete(keyOf(code));
    }
  }

  // A course of an approved extra-hours request is never obligatory: the advisor may leave it out, and the proposal says
  // what that means (the student asked for it, and its hours were approved for it).
  for (const code of exclude) {
    const request = extraHoursRequestFor(facts, code);
    if (!request || isMandatory(facts, code)) continue;
    warnings.push({
      code: 'EXTRA_HOURS_COURSE_LEFT_OUT',
      ref: 'REQ-087, REQ-092',
      message: `${code} was left out, but it is part of an extra-hours request approved for ${request.totalHours} hours${request.paymentPending ? ' (the student has not chosen how to pay yet)' : ''}. The student asked for it, and those hours were approved for it. Add it back if this was not intended`,
    });
  }

  // 1. what the advisor already put in the draft (or the proposal they are still reviewing). A course whose
  // mandatory-course removal was approved is not kept: the approval took it out of this term's schedule (REQ-069), so
  // keeping it would quietly undo the Coordinator's decision. It comes back only when the advisor asks for it (include).
  const before = base ?? draftCodes(facts);
  const keptReason = base ? 'In the proposal you are reviewing' : 'Already in the draft';
  const includeKeys = new Set(include.map(keyOf));
  for (const code of before) {
    if (excludeKeys.has(keyOf(code))) continue;
    if (isRemovalApproved(facts, code) && !includeKeys.has(keyOf(code))) continue;
    add(code, isMandatory(facts, code) ? 'mandatory' : 'kept', keptReason);
  }

  // 2. mandatory courses offered this term. In the bachelor term a mandatory course can only be taken as one of the
  // project's courses (REQ-060): it is reported, never added here.
  const { offered, notOffered } = mandatorySplit(facts);
  for (const m of offered) {
    if (
      facts.bachelor &&
      !facts.bachelor.allowedCodes.some((c) => keyOf(c) === keyOf(m.courseCode))
    ) {
      warnings.push({
        code: 'BACHELOR_MANDATORY',
        ref: 'REQ-060, REQ-064',
        message: `${m.courseCode} is mandatory, but in the bachelor term it can only be taken as one of the bachelor project's courses: add it on the Bachelor project page or request its removal (REQ-064)`,
      });
      continue;
    }
    add(
      m.courseCode,
      'mandatory',
      `Mandatory: the student ${m.reason === 'unattended' ? 'did not attend' : 'failed'} it`,
    );
  }
  for (const m of notOffered) {
    warnings.push({
      code: 'MANDATORY_NOT_OFFERED',
      ref: 'REQ-079',
      message: `${m.courseCode} is mandatory but has no published offering in ${facts.term.label}, so it cannot be taken now`,
    });
  }

  // 3. mandatory hours above the limit: the advisor must act before any other course can be added
  const lockedHours = hoursOf(
    plan.filter((p) => p.kind === 'mandatory').map((p) => p.code),
    facts.catalogue,
  );
  let overLimit = false;
  if (lockedHours > cap) {
    overLimit = true;
    const options = extraHoursOptions(facts, lockedHours);
    const next = options.possible
      ? `Request ${options.neededHours} extra hours for the student (REQ-083); the Coordinator decides`
      : `Extra hours are not possible (${options.reasons.join('; ')}), so request the removal of a mandatory course (REQ-064) if the student qualifies`;
    const pending = options.pending.length
      ? ` A request for ${options.pending.map((p) => `${p.hours} hours`).join(', ')} is already waiting for the Coordinator.`
      : '';
    blockers.push({
      code: 'OVER_ALLOWANCE',
      ref: 'REQ-063, REQ-083, REQ-064',
      message: `The mandatory courses need ${lockedHours} hours but ${cap} are allowed. ${next}.${pending}`,
    });
  }

  // 4. courses of approved extra-hours requests (never while the mandatory courses already exceed the limit). Only a
  // full build adds them by itself: a change to a draft or a proposal (fillEligible false) keeps what the advisor chose,
  // so a course the advisor took out does not come back.
  if (!overLimit && fillEligible) {
    for (const request of facts.extraHours.filter((r) => r.counts)) {
      for (const c of request.courses) {
        if (inPlan(c.code) || excludeKeys.has(keyOf(c.code))) continue;
        const check = checkAdd(facts, c.code, planCodes());
        if (check.legal) {
          add(
            check.code,
            'extra_hours',
            `In the extra-hours request approved for ${request.totalHours} hours`,
          );
        } else {
          skipped.push({
            code: c.code,
            kind: 'extra_hours',
            reason: check.violations.map((v) => v.message).join('; '),
          });
        }
      }
      if (request.paymentPending) {
        warnings.push({
          code: 'EXTRA_HOURS_PAYMENT',
          ref: 'REQ-081, REQ-090',
          message: `The approved extra-hours request (${request.totalHours} hours) waits for the student's payment choice: the schedule cannot be processed until the student chooses (REQ-081, REQ-090)`,
        });
      }
    }
  }

  // advisor's own requests ("include CSEN 963"): the same checks as any course, and nothing while over the limit
  for (const code of include) {
    if (inPlan(code)) continue;
    if (overLimit) {
      blockers.push({
        code: 'OVER_ALLOWANCE_FIRST',
        ref: 'REQ-063',
        message: `${code} waits: the mandatory courses already exceed the hour limit, so nothing else can be added yet`,
      });
      continue;
    }
    const check = checkAdd(facts, code, planCodes());
    if (!check.legal) {
      blockers.push({
        code: 'ILLEGAL_COURSE',
        ref: check.violations.map((v) => v.ref).join('; '),
        message: `${check.code} cannot be added: ${check.violations.map((v) => v.message).join('; ')}`,
      });
      continue;
    }
    add(check.code, 'requested', 'Requested by the advisor');
  }

  // Keep only the courses that fit together (seats, required sessions, clashes, hours), mandatory courses first.
  const placed = [];
  const byPriorityOrder = [...plan].sort((a, b) => PLACE_ORDER[a.kind] - PLACE_ORDER[b.kind]);
  for (const p of byPriorityOrder) {
    const input = courseInput(facts, p.code);
    if (p.kind !== 'mandatory') {
      const hours = facts.catalogue.get(keyOf(p.code))?.creditHours ?? 0;
      const used =
        hoursOf(
          placed.map((x) => x.code),
          facts.catalogue,
        ) +
        hoursOf(
          skipped.filter((x) => x.kind === 'mandatory').map((x) => x.code),
          facts.catalogue,
        );
      if (used + hours > cap) {
        skipped.push({
          code: p.code,
          kind: p.kind,
          reason: `${p.code} no longer fits in the ${cap}-hour limit`,
        });
        continue;
      }
    }
    if (!input) {
      skipped.push({
        code: p.code,
        kind: p.kind,
        reason: `${p.code} has no published offering in ${facts.term.label}`,
      });
      continue;
    }
    const attempt = solve({
      courses: [...placed.map((x) => x.input), input],
      firstOnly: true,
      timeBudgetMs: 250,
    });
    if (attempt.feasible) {
      placed.push({ ...p, input });
    } else {
      const reason = attempt.problems.map((x) => x.message).join('; ');
      skipped.push({ code: p.code, kind: p.kind, reason });
      if (p.kind === 'mandatory') {
        blockers.push({
          code: attempt.problems[0]?.code === 'NO_CAPACITY' ? 'NO_CAPACITY' : 'NO_LEGAL_SCHEDULE',
          ref: 'REQ-063, REQ-076, REQ-079',
          message: `No legal schedule can include the mandatory course ${p.code}: ${reason}`,
        });
      }
    }
  }

  // 5. eligible courses by rank. The hours of a mandatory course that could not be placed stay reserved for it.
  const reserved = hoursOf(
    skipped.filter((s) => s.kind === 'mandatory').map((s) => s.code),
    facts.catalogue,
  );
  const usedKeys = new Set([
    ...plan.map((p) => keyOf(p.code)),
    ...excludeKeys,
    ...facts.mandatory.candidates.map((m) => keyOf(m.courseCode)),
    // never suggested again by itself: its removal was approved for this term
    ...facts.mandatory.removed.map((m) => keyOf(m.courseCode)),
  ]);
  const ranked = rankEligible(facts, usedKeys);
  const chosenEligible = [];
  if (fillEligible && !overLimit) {
    for (const course of ranked) {
      if (outOfTime()) {
        warnings.push({
          code: 'SEARCH_LIMIT',
          message: 'Not every eligible course was checked: the time limit was reached',
        });
        break;
      }
      const used =
        hoursOf(
          placed.map((p) => p.code),
          facts.catalogue,
        ) + reserved;
      // an eligible course that cannot be added is listed with its reason, so the advisor knows why nothing else came
      const notAdded = (reason) => skipped.push({ code: course.code, kind: 'eligible', reason });
      if (used + course.creditHours > cap) {
        notAdded(`${course.code} (${course.creditHours} hours) does not fit in the ${cap}-hour limit`);
        continue;
      }
      const check = checkAdd(facts, course.code, placed.map((p) => p.code));
      if (!check.legal) {
        notAdded(check.violations.map((v) => v.message).join('; '));
        continue;
      }
      const input = courseInput(facts, course.code);
      if (!input) {
        notAdded(`${course.code} has no published offering in ${facts.term.label}`);
        continue;
      }
      const attempt = solve({
        courses: [...placed.map((x) => x.input), input],
        firstOnly: true,
        timeBudgetMs: 250,
      });
      if (!attempt.feasible) {
        notAdded(attempt.problems.map((x) => x.message).join('; '));
        continue;
      }
      placed.push({
        code: course.code,
        kind: 'eligible',
        reason: `Suggested: ${course.reasons.join(', ')}`,
        input,
      });
      chosenEligible.push(course.code);
    }
  }

  // 6. the best slots for the preferences
  const final = placed.length
    ? solve({ courses: placed.map((p) => p.input), preferences: prefs, timeBudgetMs: 900 })
    : { feasible: true, sessions: [], byCourse: new Map(), complete: true };
  if (!final.feasible) {
    // cannot happen (every course was added only when it fit), but never present an illegal schedule
    blockers.push({
      code: 'NO_LEGAL_SCHEDULE',
      message: final.problems.map((p) => p.message).join('; '),
    });
  }
  if (final.feasible && !final.complete) {
    warnings.push({
      code: 'SEARCH_LIMIT',
      message: 'There were many possible timetables; the best one found in the time limit is shown',
    });
  }

  const sessions = final.feasible ? final.sessions : [];
  const entries = sessions.map((s) => ({
    offeringId: s.offeringId,
    slotId: s.slotId,
    week: s.week,
  }));
  const courses = placed.map((p) => {
    const course = facts.catalogue.get(keyOf(p.code));
    const list = final.feasible ? (final.byCourse.get(p.input.code) ?? []) : [];
    return {
      code: course?.code ?? p.code,
      name: course?.name ?? '',
      creditHours: course?.creditHours ?? 0,
      kind: p.kind,
      kindLabel: KIND_LABEL[p.kind],
      reason: p.reason,
      extraHoursPaymentPending: Boolean(extraHoursRequestFor(facts, p.code)?.paymentPending),
      sessions: list.map((s) => ({ ...s, text: describeSession(s) })),
    };
  });

  // alternatives: an eligible course the advisor could take instead of a suggested one (same rules, still fits)
  const alternatives = [];
  for (const code of chosenEligible.slice(0, 4)) {
    if (outOfTime()) break;
    const others = placed.filter((p) => p.code !== code);
    const usedWithout =
      hoursOf(
        others.map((p) => p.code),
        facts.catalogue,
      ) + reserved;
    for (const option of ranked) {
      if (
        chosenEligible.includes(option.code) ||
        alternatives.filter((a) => a.insteadOf === code).length >= 2
      )
        continue;
      if (usedWithout + option.creditHours > cap) continue;
      const input = courseInput(facts, option.code);
      if (!input) continue;
      const attempt = solve({
        courses: [...others.map((p) => p.input), input],
        firstOnly: true,
        timeBudgetMs: 150,
      });
      if (attempt.feasible) {
        alternatives.push({
          insteadOf: code,
          use: option.code,
          creditHours: option.creditHours,
          why: option.reasons.join(', '),
        });
      }
    }
  }

  // The courses of the draft this proposal takes out: exactly the non-mandatory ones that are not in the proposal.
  const placedKeys = new Set(placed.map((p) => keyOf(p.code)));
  const removed = draftCodes(facts).filter(
    (code) => !isMandatory(facts, code) && !placedKeys.has(keyOf(code)),
  );

  // Approved mandatory-course removals (REQ-069): the warning says exactly what this proposal does with the course.
  const removedKeys = new Set(removed.map(keyOf));
  for (const m of facts.mandatory.removed) {
    const key = keyOf(m.courseCode);
    let message;
    if (placedKeys.has(key)) {
      message = `${m.courseCode} is no longer mandatory because its mandatory-course removal was approved. It is in this proposal only because you asked for it`;
    } else if (removedKeys.has(key)) {
      message = `${m.courseCode} is taken out of the draft: its mandatory-course removal was approved, so the student does not take it this term`;
    } else {
      message = `${m.courseCode} was left out: its mandatory-course removal was approved, so the student does not take it this term`;
    }
    warnings.push({ code: 'MANDATORY_REMOVED', ref: 'REQ-069', message });
  }

  // 7. dry run of the draft editor's validation on exactly what would be saved
  const proposedMandatory = courses.filter((c) => c.kind === 'mandatory').map((c) => c.code);
  for (const s of skipped.filter((x) => x.kind === 'mandatory')) proposedMandatory.push(s.code);
  const issues = validateProposal(facts, {
    entries: sessions,
    mandatoryCodes: proposedMandatory,
    courses,
  });
  const used = hoursOf(
    courses.map((c) => c.code),
    facts.catalogue,
  );

  let status = STATUS.COMPLETE;
  if (blockers.some((b) => ['NO_CAPACITY', 'NO_LEGAL_SCHEDULE'].includes(b.code)))
    status = STATUS.IMPOSSIBLE;
  else if (overLimit) status = STATUS.NEEDS_ACTION;
  else if (skipped.length || blockers.length || issues.length) status = STATUS.PARTIAL;

  return plain({
    status,
    student: { studentId: facts.student.studentId, fullName: facts.student.fullName },
    term: { id: facts.term.id, label: facts.term.label },
    baseVersion: facts.schedule?.version ?? null,
    base: fingerprint(facts),
    createsDraft: !facts.schedule,
    hours: {
      allowance: facts.hours.allowance,
      approvedExtra: facts.hours.approvedExtra,
      cap,
      used,
      remaining: Math.max(0, cap - used),
      onProbation: facts.student.onProbation,
    },
    courses,
    entries,
    mandatoryCodes: proposedMandatory,
    addedCodes: courses.filter((c) => c.kind !== 'mandatory').map((c) => c.code),
    removedCodes: removed,
    skipped,
    alternatives,
    preferences: prefs.length
      ? preferenceReport(
          prefs,
          sessions,
          placed.map((p) => p.input),
        )
      : [],
    preferencesSubmitted: Boolean(facts.preferences),
    studentNote: facts.preferences?.note ?? '',
    warnings,
    blockers,
    issues,
    searchComplete: final.feasible ? final.complete : true,
  });
}

// The draft editor's own validation (REQ-079) on the proposed schedule, plus the hour limit, without saving.
export function validateProposal(facts, { entries, mandatoryCodes, courses }) {
  const schedule = {
    status: ADVISING_SCHEDULE_STATUS.DRAFT,
    entries: entries.map((s) => ({
      offering: s.offeringId,
      courseCode: s.courseCode,
      slotType: s.type,
      slotId: s.slotId,
      week: s.week ?? null,
    })),
    mandatoryCourses: mandatoryCodes,
    addedCourses: courses.filter((c) => c.kind !== 'mandatory').map((c) => c.code),
  };
  const { raw } = facts;
  const issues = validateDraft(schedule, raw.term, {
    offeringsById: raw.offeringsById,
    coursesById: raw.coursesById,
    mandatory: facts.mandatory.candidates,
    bachelor: raw.bachelor,
    records: raw.records,
    student: raw.student,
  });
  const used = hoursOf(
    courses.map((c) => c.code),
    facts.catalogue,
  );
  if (used > capOf(facts)) {
    issues.push({
      code: 'CREDIT_HOURS_OVER',
      message: `The schedule has ${used} hours but ${capOf(facts)} are allowed`,
    });
  }
  return issues.filter((i) => i.code !== 'EMPTY' || entries.length === 0);
}
