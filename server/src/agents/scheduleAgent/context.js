import { describePreference } from './preferences.js';
import { rankEligible } from './ranking.js';
import { capOf, draftCodes, mandatorySplit } from './rules.js';
import { describeSession, hoursOf, keyOf } from './schedule.js';

// The short summary of the facts that goes into the agent's prompt on every message, so most questions are answered
// in ONE model call without asking tools first (faster). It holds no names, emails or IDs of other people: only this
// student's academic facts. Anything more detailed comes from a tool.

const date = (value) => (value ? new Date(value).toISOString().slice(0, 10) : null);

export function compactContext(facts, { lastProposal = null, pendingProposal = null } = {}) {
  const inDraft = draftCodes(facts);
  const slotsByCode = new Map();
  for (const e of facts.schedule?.entries ?? []) {
    const offering = facts.offeringsByCode.get(keyOf(e.courseCode));
    const slot = offering?.slots.find((s) => s.id === e.slotId);
    if (!slot) continue;
    const list = slotsByCode.get(keyOf(e.courseCode)) ?? [];
    list.push(describeSession({ ...slot, week: e.week }));
    slotsByCode.set(keyOf(e.courseCode), list);
  }
  const { offered, notOffered } = mandatorySplit(facts);
  const excluded = new Set([
    ...inDraft.map(keyOf),
    ...facts.mandatory.candidates.map((m) => keyOf(m.courseCode)),
  ]);

  return {
    student: {
      major: facts.student.major,
      semester: facts.student.currentSemester,
      gpa: facts.student.gpa,
      standing: facts.student.standing,
      onProbation: facts.student.onProbation,
      graduatingWithinYear: facts.student.graduatingWithinYear,
      advisingReasons: facts.student.advisingReasons,
    },
    term: {
      label: facts.term.label,
      advisingDeadline: date(facts.term.advisingDeadline),
      advisingOpen: facts.term.isOpen,
    },
    creditHours: {
      allowance: facts.hours.allowance,
      approvedExtraHours: facts.hours.approvedExtra,
      limit: capOf(facts),
      inDraft: hoursOf(inDraft, facts.catalogue),
      maximumAnyStudent: facts.hours.maximum,
    },
    draft: facts.schedule
      ? {
          status: facts.schedule.status,
          editable: facts.schedule.isEditable,
          courses: inDraft.map((code) => ({
            code,
            hours: facts.catalogue.get(keyOf(code))?.creditHours ?? null,
            mandatory: facts.mandatory.candidates.some((m) => keyOf(m.courseCode) === keyOf(code)),
            // not mandatory any more: an automatic draft leaves it out unless the advisor asks for it
            removalApproved: facts.mandatory.removed.some(
              (m) => keyOf(m.courseCode) === keyOf(code),
            ),
            slots: slotsByCode.get(keyOf(code)) ?? [],
          })),
        }
      : { status: 'none', canCreate: facts.canCreateDraft },
    mandatory: {
      offeredThisTerm: offered.map((m) => ({
        code: m.courseCode,
        hours: m.creditHours,
        reason: m.reason,
        removalRequest: m.removalRequest?.status ?? null,
      })),
      notOfferedThisTerm: notOffered.map((m) => m.courseCode),
      removedByApprovedRemoval: facts.mandatory.removed.map((m) => m.courseCode),
    },
    extraHoursRequests: facts.extraHours.map((r) => ({
      status: r.status,
      payment: r.settlementStatus,
      hours: r.totalHours,
      courses: r.courses.map((c) => c.code),
      sent: date(r.createdAt),
      hoursCount: r.counts,
    })),
    eligibleCourses: rankEligible(facts, excluded).map((c) => ({
      code: c.code,
      name: c.name,
      hours: c.creditHours,
      type: c.type,
      semester: c.recommendedSemester,
      why: c.reasons.join('; '),
    })),
    preferences: facts.preferences
      ? {
          ranked: facts.preferences.items.map((p) => `${p.priority}. ${describePreference(p)}`),
          // left out when empty, so the model never reads (or repeats) "null"
          ...(facts.preferences.note ? { note: facts.preferences.note } : {}),
        }
      : null,
    bachelorTerm: facts.bachelor ? { allowedCourses: facts.bachelor.allowedCodes } : null,
    proposalWaitingForConfirm: pendingProposal
      ? {
          courses: (pendingProposal.courses ?? []).map((c) => c.code),
          hours: pendingProposal.hours?.used ?? null,
          status: pendingProposal.status ?? null,
        }
      : null,
    lastProposal: lastProposal
      ? {
          status: lastProposal.status,
          courses: lastProposal.courses.map((c) => `${c.code} (${c.kindLabel})`),
          hoursUsed: lastProposal.hours.used,
          blockers: lastProposal.blockers.map((b) => b.message),
        }
      : null,
  };
}
