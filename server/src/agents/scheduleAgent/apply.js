import { ApiError } from '../../utils/ApiError.js';
import { createDraft, saveDraft } from '../../services/advisingSchedule.service.js';
import { saveMandatoryCourses } from '../../services/advisingCourses.service.js';
import { addCourseToDraft, removeCourseFromDraft } from '../../services/draftCourses.service.js';
import { fingerprint } from './engine.js';
import { loadFacts } from './facts.js';
import { checkAdd, draftCodes, isMandatory } from './rules.js';
import { keyOf } from './schedule.js';

// Saves a proposal into the student's draft, only after the advisor confirmed it. It writes ONLY through the draft
// editor's own functions (create the draft, remove or add a course, choose the mandatory courses, save the slots), so
// every rule, seat change and transaction of the draft editor applies; nothing is written directly.
// It never marks the schedule ready, processes or reopens it, and never sends a request.
//
// The draft editor saves in several steps, each in its own transaction. So everything that can be checked is checked
// BEFORE the first write (the draft is exactly what the proposal was built from, every slot still has a seat, every
// course still passes the rules), and a failure after the first write says plainly that part of the change was saved.

// An error for a change that stopped after something was already saved.
function partialError(err) {
  const reason = err instanceof ApiError ? err.message : 'an unexpected error';
  const error = ApiError.conflict(
    `Only part of the change was saved: ${reason}. Reload the draft and check it, or build a new proposal`,
  );
  error.partial = true;
  return error;
}

// Checks the proposal against the facts as they are now; returns a message when it can no longer be applied.
function preflight(facts, proposal) {
  if (JSON.stringify(fingerprint(facts)) !== JSON.stringify(proposal.base)) {
    return 'The draft changed since this proposal was made. Build a new proposal and try again';
  }
  const mandatoryNow = new Set(facts.mandatory.candidates.map((m) => keyOf(m.courseCode)));
  const stale = proposal.mandatoryCodes.find((code) => !mandatoryNow.has(keyOf(code)));
  if (stale)
    return `${stale} is no longer a mandatory course for this student. Build a new proposal`;

  // the student's own seats (only a draft that holds its seats has any): saving them again takes no new seat
  const held = new Set(
    (facts.schedule?.seatsHeld ? facts.schedule.entries : []).map((e) => e.slotId),
  );
  for (const entry of proposal.entries) {
    const slot = [...facts.offeringsByCode.values()]
      .find((o) => o.offeringId === entry.offeringId)
      ?.slots.find((s) => s.id === entry.slotId);
    if (!slot) return 'A slot of this proposal is no longer offered. Build a new proposal';
    if (slot.remaining <= 0 && !held.has(entry.slotId)) {
      return `A slot of this proposal ran out of seats (${slot.type} ${slot.day} ${slot.startTime}). Build a new proposal`;
    }
  }
  // every course that is NEW in the draft must still pass the course rules and the hour limit, added one by one
  // (the draft editor checks exactly this when it adds a course)
  const inDraft = new Set(draftCodes(facts).map(keyOf));
  const codes = [...proposal.mandatoryCodes];
  for (const code of proposal.addedCodes) {
    if (!inDraft.has(keyOf(code))) {
      const check = checkAdd(facts, code, codes);
      if (!check.legal) {
        return `${code} can no longer be added: ${check.violations.map((v) => v.message).join('; ')}`;
      }
    }
    codes.push(code);
  }
  return null;
}

/**
 * Applies `proposal` (engine.js) to the draft of `studentId` for the proposal's term.
 * Refuses (before any write) when the draft is no longer what the proposal was built from.
 */
export async function applyProposal(viewer, studentId, proposal) {
  const termId = proposal.term.id;
  const facts = await loadFacts(viewer, studentId, { termId });

  if (facts.schedule) {
    if (!facts.schedule.isEditable) {
      throw ApiError.conflict(
        'This schedule can no longer be edited, so the proposal was not applied',
      );
    }
  } else if (!facts.canCreateDraft) {
    throw ApiError.forbidden(
      `The advising deadline for ${facts.term.label} has passed. A draft can no longer be created`,
    );
  }
  const problem = preflight(facts, proposal);
  if (problem) throw ApiError.conflict(problem);

  let wrote = false;
  try {
    if (!facts.schedule) {
      await createDraft(viewer, studentId, { termId });
      wrote = true;
    }
    // Courses the proposal takes out: exactly the list it shows (never a mandatory course).
    for (const code of proposal.removedCodes) {
      if (isMandatory(facts, code)) continue;
      await removeCourseFromDraft(viewer, studentId, code, { termId });
      wrote = true;
    }
    // Mandatory courses first (REQ-063), then the other courses (REQ-071), then every slot in one save (REQ-074 to 078).
    await saveMandatoryCourses(viewer, studentId, { termId, courseCodes: proposal.mandatoryCodes });
    wrote = true;
    // A course is already in the draft when it was added OR when only its slots are saved (drafts saved before courses
    // were listed separately): adding it again would be refused as "already in the draft" after the first write.
    const already = new Set(
      [
        ...(facts.schedule?.addedCourses ?? []),
        ...(facts.schedule?.entries ?? []).map((e) => e.courseCode),
      ].map(keyOf),
    );
    for (const code of proposal.addedCodes) {
      if (!already.has(keyOf(code)))
        await addCourseToDraft(viewer, studentId, { termId, courseCode: code });
    }
    const saved = await saveDraft(viewer, studentId, {
      termId,
      entries: proposal.entries.map((e) => ({
        offeringId: e.offeringId,
        slotId: e.slotId,
        week: e.week ?? null,
      })),
    });
    return {
      status: saved.schedule?.status,
      courses: saved.registered?.courseCount ?? null,
      creditHours: saved.registered?.totalCreditHours ?? null,
      issues: saved.readiness?.issues ?? [],
    };
  } catch (err) {
    throw wrote ? partialError(err) : err;
  }
}
