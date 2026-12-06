import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { buildProposal } from './engine.js';
import { byPriority, preferenceReport } from './preferences.js';
import { rankEligible } from './ranking.js';
import {
  capOf,
  checkAdd,
  checkSwap,
  courseInput,
  draftCodes,
  extraHoursOptions,
  mandatorySplit,
} from './rules.js';
import { describeSession, hoursOf, keyOf } from './schedule.js';
import { plainJson } from './plain.js';
import { solve } from './solver.js';

// The schedule agent's tools (LangChain). Every tool reads the facts of THIS student and term (facts.js), which the
// server loaded for the signed-in advisor: the model cannot pick another student, term or user. No tool writes to the
// database. The two tools that change the draft (build_proposal, propose_changes) only prepare a proposal and leave it
// waiting for the advisor's confirmation; the server applies it later through the draft editor's own functions.

const codeArg = z.string().min(2).max(20).describe('A course code, for example "CSEN 301"');

// A proposal shortened for the model (the full one is kept on the server).
const proposalBrief = (p) => ({
  status: p.status,
  hours: p.hours,
  courses: p.courses.map((c) => ({
    code: c.code,
    hours: c.creditHours,
    kind: c.kindLabel,
    reason: c.reason,
  })),
  notAdded: p.skipped,
  insteadOptions: p.alternatives,
  preferencesNotMet: p.preferences.filter((x) => x.status !== 'met'),
  warnings: p.warnings.map((w) => ({ ref: w.ref ?? null, message: w.message })),
  blockers: p.blockers.map((b) => ({ ref: b.ref ?? null, message: b.message })),
  validationIssues: p.issues.map((i) => i.message),
  meaning: STATUS_MEANING[p.status],
  waitingForConfirmation: p.entries.length > 0,
});

const STATUS_MEANING = {
  complete: 'A legal draft that can be marked ready after it is saved.',
  partial:
    'A legal draft, but some courses could not be added (see notAdded); it can be saved and fixed later.',
  needs_action:
    'The mandatory courses exceed the hour limit: the advisor must request extra hours or a removal first. The proposal holds only what fits.',
  impossible:
    'No legal schedule can include every mandatory course (see blockers). The proposal holds everything else; it can be saved, but cannot be marked ready until the blockers are solved.',
};

/**
 * The tools bound to one request. `ctx` = { facts, pendingProposal, state } where state collects what the tools
 * prepared: state.proposal (the full proposal) and state.proposalKind ('auto_build' | 'changes').
 * pendingProposal is the proposal still waiting for the advisor's Confirm: changes asked for now apply to it.
 */
export function buildTools(ctx) {
  const { facts } = ctx;
  const pendingBase = () => ctx.pendingProposal?.courses?.map((c) => c.code) ?? null;

  const checkCourseTool = tool(async ({ code }) => plainJson(checkAdd(facts, code)), {
    name: 'check_course',
    description:
      "Checks whether ONE course can be added to this student's current draft: every rule it breaks (prerequisites, already passed, season, major, offering, bachelor term, mandatory-first, credit hours, seats, clashes), with the requirement reference.",
    schema: z.object({ code: codeArg }),
  });

  const checkSwapTool = tool(
    async ({ remove, add }) => plainJson(checkSwap(facts, remove, add)),
    {
      name: 'check_swap',
      description:
        'Checks whether a course in the draft can be replaced by another course: yes or no, and every rule broken (a mandatory course cannot be removed without an approved removal).',
      schema: z.object({
        remove: codeArg.describe('The course to take out'),
        add: codeArg.describe('The course to put in'),
      }),
    },
  );

  const courseDetailsTool = tool(
    async ({ code }) => {
      const key = keyOf(code);
      const course = facts.catalogue.get(key);
      if (!course) return plainJson({ code, found: false });
      const offering = facts.offeringsByCode.get(key);
      const unlocks = [...facts.catalogue.values()]
        .filter((c) => (c.prerequisites ?? []).some((p) => keyOf(p) === key))
        .map((c) => c.code);
      return plainJson({
        code: course.code,
        name: course.name,
        creditHours: course.creditHours,
        hours: {
          lecture: course.lectureHours,
          tutorial: course.tutorialHours,
          lab: course.labHours,
        },
        type: course.type,
        offeredInSeasons: course.offeringSeasons ?? [],
        prerequisites: (course.prerequisites ?? []).map((p) => ({
          code: p,
          passedByStudent: facts.history.passed.has(keyOf(p)),
        })),
        prerequisiteOf: unlocks,
        offeredThisTerm: Boolean(offering),
        slots: (offering?.slots ?? []).map((s) => ({
          text: describeSession(s),
          seatsLeft: Math.max(0, s.remaining),
        })),
      });
    },
    {
      name: 'get_course_details',
      description:
        'Catalogue facts of a course: hours, type, prerequisites (and whether the student passed them), which courses it unlocks, seasons, and its slots with seats left this term.',
      schema: z.object({ code: codeArg }),
    },
  );

  const eligibleTool = tool(
    async () => {
      const codes = draftCodes(facts);
      const excluded = new Set([
        ...codes.map(keyOf),
        ...facts.mandatory.candidates.map((m) => keyOf(m.courseCode)),
      ]);
      const ranked = rankEligible(facts, excluded).slice(0, 15);
      return plainJson(
        ranked.map((c) => {
          const check = checkAdd(facts, c.code, codes);
          return {
            code: c.code,
            name: c.name,
            hours: c.creditHours,
            whySuggested: c.reasons,
            canAddNow: check.legal,
            blockedBy: check.violations.map((v) => v.message),
          };
        }),
      );
    },
    {
      name: 'list_eligible_courses',
      description:
        'The eligible courses (REQ-070) not yet in the draft, in the suggested order with reasons, and whether each can be added to the current draft now (hours, seats, clashes).',
      schema: z.object({}),
    },
  );

  const hoursTool = tool(
    async () => {
      const codes = draftCodes(facts);
      const inDraft = hoursOf(codes, facts.catalogue);
      const { offered } = mandatorySplit(facts);
      const mandatoryHours = hoursOf(
        offered.map((m) => m.courseCode),
        facts.catalogue,
      );
      return plainJson({
        allowance: facts.hours.allowance,
        standardAllowance: facts.hours.standard,
        onProbation: facts.student.onProbation,
        approvedExtraHours: facts.hours.approvedExtra,
        limit: capOf(facts),
        hoursInDraft: inDraft,
        mandatoryHoursOfferedThisTerm: mandatoryHours,
        extraHoursIfOneMoreFourHourCourse: extraHoursOptions(facts, inDraft + 4),
        extraHoursRequests: facts.extraHours,
      });
    },
    {
      name: 'explain_credit_hours',
      description:
        "The student's credit-hour allowance (REQ-059), probation, approved extra hours, hours in the draft, mandatory hours, and whether extra hours can be requested (REQ-083).",
      schema: z.object({}),
    },
  );

  const preferencesTool = tool(
    async () => {
      const prefs = byPriority(facts.preferences?.items ?? []);
      if (!prefs.length)
        return plainJson({ submitted: Boolean(facts.preferences), preferences: [] });
      const codes = draftCodes(facts);
      const inputs = codes.map((c) => courseInput(facts, c)).filter(Boolean);
      const sessions = [];
      for (const e of facts.schedule?.entries ?? []) {
        const input = inputs.find((i) => i.offeringId === e.offeringId);
        const slot = input?.slots.find((s) => s.id === e.slotId);
        if (slot) sessions.push({ ...slot, slotId: slot.id, courseCode: input.code, week: e.week });
      }
      return plainJson({
        note: facts.preferences.note || null,
        currentDraft: preferenceReport(prefs, sessions, inputs),
        bestPossibleForTheseCourses: solve({
          courses: inputs,
          preferences: prefs,
          timeBudgetMs: 500,
        }).feasible
          ? 'A re-planned timetable is available through build_proposal or propose_changes'
          : 'These courses cannot be re-planned without a clash',
      });
    },
    {
      name: 'check_preferences',
      description:
        "How the current draft meets the student's ranked preferences, each met, partly met or not met, and why.",
      schema: z.object({}),
    },
  );

  const buildProposalTool = tool(
    async ({ include = [], exclude = [] }) => {
      const proposal = buildProposal(facts, { include, exclude, fillEligible: true });
      ctx.state.proposal = proposal;
      ctx.state.proposalKind = 'auto_build';
      return plainJson(proposalBrief(proposal));
    },
    {
      name: 'build_proposal',
      description:
        'Builds a complete proposed draft automatically (mandatory courses first, approved extra-hours courses, then eligible courses by rank, best slots for the preferences). Optional include/exclude lists of course codes. Saves NOTHING: the advisor must confirm it.',
      schema: z.object({
        include: z.array(codeArg).max(10).optional(),
        exclude: z.array(codeArg).max(10).optional(),
      }),
    },
  );

  const proposeChangesTool = tool(
    async ({ add = [], remove = [] }) => {
      const proposal = buildProposal(facts, {
        include: add,
        exclude: remove,
        fillEligible: false,
        base: pendingBase(),
      });
      ctx.state.proposal = proposal;
      ctx.state.proposalKind = 'changes';
      return plainJson(proposalBrief(proposal));
    },
    {
      name: 'propose_changes',
      description:
        'Prepares specific changes (add and/or remove courses, for example a swap), re-planning the slots. If a proposal is waiting for confirmation, the changes apply to that proposal; otherwise to the current draft. Illegal changes are refused with the rule. Saves NOTHING: the advisor must confirm it.',
      schema: z.object({
        add: z.array(codeArg).max(6).optional(),
        remove: z.array(codeArg).max(6).optional(),
      }),
    },
  );

  return [
    checkCourseTool,
    checkSwapTool,
    courseDetailsTool,
    eligibleTool,
    hoursTool,
    preferencesTool,
    buildProposalTool,
    proposeChangesTool,
  ];
}
