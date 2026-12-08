import { describe, it, expect, vi, afterEach } from 'vitest';
import { AIMessage } from '@langchain/core/messages';
import { buildProposal } from '../src/agents/scheduleAgent/engine.js';
import { checkAdd, courseInput } from '../src/agents/scheduleAgent/rules.js';
import { hideToolNames, stripRefs } from '../src/agents/scheduleAgent/plain.js';
import {
  answerMessage,
  coursesToCheck,
  parseAnswer,
  systemPrompt,
} from '../src/agents/scheduleAgent/graph.js';
import { explainCourse } from '../src/agents/scheduleAgent/tools.js';
import {
  hasBadWording,
  summaryFacts,
  templateSummary,
  writeSummary,
} from '../src/agents/scheduleAgent/report.js';
import { setChatModelFactory } from '../src/services/ai/llm.js';
import { approvedExtraHours, makeFacts } from './helpers/scheduleAgentFacts.js';

// Schedule agent (extra feature): the five bugs found while trying the auto-build and the chat. No database, no AI.

vi.mock('../src/config/env.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, isGeminiConfigured: () => true };
});
afterEach(() => setChatModelFactory(null));

// A draft (facts.schedule) holding every slot of the given courses, as a saved draft with its seats held.
function withDraft(facts, codes, { seatsHeld = true, mandatory = [] } = {}) {
  const entries = codes.flatMap((code) => {
    const offering = facts.offeringsByCode.get(code.toLowerCase());
    return offering.slots.map((slot) => ({
      offeringId: offering.offeringId,
      slotId: slot.id,
      week: null,
      courseCode: code,
      slotType: slot.type,
    }));
  });
  facts.schedule = {
    id: 's1',
    status: 'draft',
    isEditable: true,
    version: 'v1',
    seatsHeld,
    entries,
    mandatoryCourses: mandatory,
    addedCourses: codes.filter((c) => !mandatory.includes(c)),
  };
  return facts;
}

const fakeModel = (replies) => {
  const queue = [...replies];
  return {
    invoke: vi.fn(
      async () => queue.shift() ?? new AIMessage('{"verdict":"info","answer":"Done."}'),
    ),
  };
};

describe('bug 1: a course whose mandatory-course removal was approved', () => {
  // Like 64-14006: CSEN 301 removed by an approved removal, but still listed in the draft.
  const nada = () =>
    withDraft(makeFacts({ mandatory: [], removed: ['CSEN 301'] }), ['CSEN 301', 'HUMA 101']);

  it('is not mandatory, is not kept, and is listed as taken out of the draft', () => {
    const p = buildProposal(nada());
    expect(p.courses.map((c) => c.code)).not.toContain('CSEN 301');
    expect(p.mandatoryCodes).not.toContain('CSEN 301');
    expect(p.removedCodes).toEqual(['CSEN 301']);
    expect(p.courses.find((c) => c.code === 'HUMA 101')).toMatchObject({ kind: 'kept' });
  });

  it('has a warning that matches what the proposal does', () => {
    const p = buildProposal(nada());
    const warning = p.warnings.find((w) => w.code === 'MANDATORY_REMOVED');
    expect(warning.message).toBe(
      'CSEN 301 is taken out of the draft: its mandatory-course removal was approved, so the student does not take it this term',
    );
    // never "left out" while the proposal still shows it
    for (const w of p.warnings) {
      const code = w.message.match(/^([A-Z]+ \d+) (?:was left out|is taken out)/)?.[1];
      if (code) expect(p.courses.map((c) => c.code)).not.toContain(code);
    }
    expect(templateSummary(p)).toContain('took CSEN 301 out of the draft');
  });

  it('is not suggested again as an eligible course', () => {
    const p = buildProposal(makeFacts({ mandatory: [], removed: ['CSEN 301'] }));
    expect(p.courses.map((c) => c.code)).not.toContain('CSEN 301');
    expect(p.warnings.find((w) => w.code === 'MANDATORY_REMOVED').message).toMatch(
      /^CSEN 301 was left out/,
    );
  });

  it('comes back only when the advisor asks, as a normal course, and the warning says so', () => {
    const p = buildProposal(nada(), { include: ['CSEN 301'], fillEligible: false });
    const course = p.courses.find((c) => c.code === 'CSEN 301');
    expect(course.kind).not.toBe('mandatory');
    expect(p.mandatoryCodes).not.toContain('CSEN 301');
    const warning = p.warnings.find((w) => w.code === 'MANDATORY_REMOVED');
    expect(warning.message).toContain('is no longer mandatory');
    expect(warning.message).not.toContain('left out');
  });
});

describe("bug 2: the student's own held seat is not counted against them", () => {
  // HUMA 101 (2 lecture hours) has one lecture slot, full: its count includes the student's own seat.
  const fullHeld = (seatsHeld = true) =>
    withDraft(
      makeFacts({
        slotOverrides: {
          'HUMA 101': [
            ['lecture', 1, 'Saturday', '08:30', '10:30', { maxCapacity: 100, assignedCount: 100 }],
          ],
        },
      }),
      ['HUMA 101'],
      { seatsHeld },
    );

  it('keeps a course whose full slot the student already holds (auto-build and changes)', () => {
    for (const options of [{}, { fillEligible: false }]) {
      const p = buildProposal(fullHeld(), options);
      expect(p.courses.find((c) => c.code === 'HUMA 101')).toMatchObject({ kind: 'kept' });
      expect(p.removedCodes).not.toContain('HUMA 101');
      expect(JSON.stringify(p.skipped)).not.toMatch(/full/);
      expect(p.entries.some((e) => e.slotId === p.courses.find((c) => c.code === 'HUMA 101').sessions[0].slotId)).toBe(true);
    }
  });

  it('keeps the held seat even when the course must be planned again and every other slot is full', () => {
    // CSEN 501 needs a lecture and a tutorial. The draft holds only its lecture (full, with the student's own seat);
    // its only tutorial is full too. It is kept on the seat it holds instead of being called full and removed.
    const facts = makeFacts({
      slotOverrides: {
        'CSEN 501': [
          ['lecture', 1, 'Monday', '08:30', '10:30', { maxCapacity: 10, assignedCount: 10 }],
          ['tutorial', 1, 'Monday', '10:45', '12:45', { maxCapacity: 10, assignedCount: 10 }],
        ],
      },
    });
    const offering = facts.offeringsByCode.get('csen 501');
    const lecture = offering.slots.find((s) => s.type === 'lecture');
    facts.schedule = {
      id: 's1',
      status: 'draft',
      isEditable: true,
      version: 'v1',
      seatsHeld: true,
      entries: [
        {
          offeringId: offering.offeringId,
          slotId: lecture.id,
          week: null,
          courseCode: 'CSEN 501',
          slotType: 'lecture',
        },
      ],
      mandatoryCourses: [],
      addedCourses: ['CSEN 501'],
    };
    const input = courseInput(facts, 'CSEN 501');
    expect(input.fixedPicks).toBeUndefined(); // the held picks do not cover the tutorial: planned again
    expect(input.heldPicks).toEqual([{ slotId: lecture.id, week: null }]);
    const p = buildProposal(facts, { fillEligible: false });
    const kept = p.courses.find((c) => c.code === 'CSEN 501');
    expect(kept).toMatchObject({ kind: 'kept' });
    expect(kept.sessions.map((s) => s.slotId)).toEqual([lecture.id]);
    expect(p.removedCodes).toEqual([]);
    expect(JSON.stringify(p.skipped)).not.toMatch(/full/);
  });

  it('the course check does not call the held slot full either', () => {
    const facts = fullHeld();
    const check = checkAdd(facts, 'HUMA 101');
    expect(check.violations.map((v) => v.message).join(' ')).not.toMatch(/full/);
  });

  it('a draft saved before seats were held does not own the seat, so a full slot stays full for it', () => {
    const input = courseInput(fullHeld(false), 'HUMA 101');
    expect(input.heldSlotIds.size).toBe(0);
    expect(input.fixedPicks).toBeUndefined();
  });
});

describe('bug 3: tool names never reach the advisor', () => {
  it('rewords a tool name in the answer, the reasons and the suggestion', () => {
    const a = parseAnswer(
      JSON.stringify({
        verdict: 'info',
        answer: 'You can use propose_changes to remove CSEN 501.',
        reasons: [{ rule: 'check_course', detail: 'I ran `build_proposal` and the check_swap tool' }],
        suggestion: 'Call explain_credit_hours next. The status is needs_action.',
      }),
    );
    const all = JSON.stringify(a);
    expect(all).not.toMatch(
      /propose_changes|build_proposal|check_course|check_swap|explain_credit_hours|needs_action|_/,
    );
    expect(a.answer).toBe('You can ask me to prepare the change to remove CSEN 501.');
    expect(a.suggestion).toContain('Ask me to check the credit hours next');
  });

  it('leaves ordinary text alone', () => {
    expect(hideToolNames('CSEN 301 is mandatory. Use the draft editor.')).toBe(
      'CSEN 301 is mandatory. Use the draft editor.',
    );
  });

  it('tells the model never to show a tool name', () => {
    expect(systemPrompt({})).toMatch(/Never show the advisor the name of a tool/);
  });
});

describe('bug 4: plain summary text', () => {
  it('flags null, double negatives and "not stated" sentences', () => {
    expect(hasBadWording('The student note is null.')).toBe(true);
    expect(hasBadWording('No student preferences were not met.')).toBe(true);
    expect(hasBadWording('No action is stated.')).toBe(true);
    expect(hasBadWording('I included CSEN 301 first. Every preference is met.')).toBe(false);
  });

  it('gives the writer only the facts that exist, said positively', () => {
    const p = buildProposal(
      makeFacts({ preferences: [{ priority: 1, type: 'desiredDayOff', day: 'Sunday' }] }),
    );
    const facts = summaryFacts(p);
    expect(JSON.stringify(facts)).not.toMatch(/null/);
    expect(facts).not.toHaveProperty('studentNote');
    expect(facts).not.toHaveProperty('actionNeeded');
    expect(facts.everyPreferenceMet).toBe(true);
  });

  it('uses the template when the AI writes a bad sentence', async () => {
    const p = buildProposal(makeFacts());
    setChatModelFactory(() =>
      fakeModel([
        new AIMessage(
          'I included CSEN 301 first. The student note is null. No student preferences were not met. No action is stated.',
        ),
      ]),
    );
    const summary = await writeSummary(p);
    expect(summary.source).toBe('template');
    expect(hasBadWording(summary.text)).toBe(false);
  });

  it('the template itself is always plain', () => {
    for (const facts of [
      makeFacts(),
      makeFacts({ preferences: [{ priority: 1, type: 'desiredDayOff', day: 'Sunday' }] }),
      makeFacts({ allowance: 6, mandatory: ['CSEN 301', 'CSEN 501'] }),
    ]) {
      expect(hasBadWording(templateSummary(buildProposal(facts)))).toBe(false);
    }
  });
});

describe('bug 5: "why was X left out" is checked, never guessed', () => {
  it('recognises the questions that need the course check', () => {
    const facts = makeFacts();
    expect(coursesToCheck('Why was CSEN 501 left out?', facts)).toEqual(['CSEN 501']);
    expect(coursesToCheck("why isn't csen501 in the proposal", facts)).toEqual(['CSEN 501']);
    expect(coursesToCheck('Can CSEN 701 be added?', facts)).toEqual(['CSEN 701']);
    expect(coursesToCheck('Why is CSEN 301 there?', facts)).toEqual([]);
    expect(coursesToCheck('Why was XYZ 999 left out?', facts)).toEqual([]);
  });

  it('gives the real reason from the proposal or the rules', () => {
    const facts = makeFacts({ allowance: 6 });
    const proposal = buildProposal(facts);
    const left = proposal.skipped[0];
    expect(explainCourse(facts, left.code, proposal)).toMatchObject({
      inProposal: false,
      reason: left.reason,
    });
    // CSEN 701 needs CSEN 601: the rule is the reason
    expect(explainCourse(facts, 'CSEN 701', proposal).reason).toContain('CSEN 601');
    const removed = makeFacts({ mandatory: [], removed: ['CSEN 301'] });
    expect(explainCourse(removed, 'CSEN 301').reason).toContain('removal was approved');
  });

  it('runs the check before the model answers and hands it the real reason', async () => {
    const facts = makeFacts({ allowance: 6 });
    const proposal = buildProposal(facts);
    const left = proposal.skipped.find((s) => s.kind === 'eligible');
    const model = fakeModel([
      new AIMessage(`{"verdict":"info","answer":"${left.code} was left out: ${left.reason}."}`),
    ]);
    setChatModelFactory(() => model);
    const result = await answerMessage({
      facts,
      history: [],
      text: `Why was ${left.code} left out?`,
      lastProposal: proposal,
    });
    expect(result.toolsUsed[0]).toBe('explain_course');
    const question = String(model.invoke.mock.calls[0][0].at(-1).content);
    expect(question).toContain('COURSE CHECK');
    expect(question).toContain(left.reason);
  });

  it('the model has a tool for it, described as the first step for these questions', async () => {
    const { buildTools } = await import('../src/agents/scheduleAgent/tools.js');
    const tools = buildTools({ facts: makeFacts(), pendingProposal: null, state: {} });
    const explain = tools.find((t) => t.name === 'explain_course');
    expect(explain.description).toMatch(/FIRST/);
    expect(systemPrompt({})).toMatch(/call explain_course FIRST/);
  });
});

describe('summary: no preferences submitted means no word about preferences', () => {
  it('the template leaves preferences out', () => {
    const text = templateSummary(buildProposal(makeFacts()));
    expect(text).not.toMatch(/preferen/i);
    expect(text).toContain('of 30 allowed hours');
  });

  it('the report writer gets no preference field at all', () => {
    const facts = summaryFacts(buildProposal(makeFacts()));
    expect(JSON.stringify(facts)).not.toMatch(/preferen/i);
  });

  it('an AI summary that mentions preferences anyway is replaced by the template', async () => {
    const p = buildProposal(makeFacts());
    for (const reply of [
      'I included CSEN 301 first. Every preference is met because the student submitted no preferences.',
      'I included CSEN 301 first. Not every preference was followed because of clashes.',
    ]) {
      setChatModelFactory(() => fakeModel([new AIMessage(reply)]));
      const summary = await writeSummary(p);
      expect(summary.source).toBe('template');
      expect(summary.text).not.toMatch(/preferen/i);
    }
  });

  it('still reports preferences when the student submitted some', () => {
    const p = buildProposal(
      makeFacts({ preferences: [{ priority: 1, type: 'desiredDayOff', day: 'Sunday' }] }),
    );
    expect(templateSummary(p)).toContain("Every one of the student's preferences is met");
  });
});

describe('nothing the advisor sees refers to the project requirements', () => {
  const REQUIREMENT_TALK =
    /REQ[- ]?\d|project requirements?|requirements? (?:sheet|document|excel)|\bexcel\b|workbook|\bper the spec|\bspec\b/i;

  it('removes the pointer and keeps the rule', () => {
    expect(
      stripRefs('As mentioned in the project requirements, students on probation cannot receive extra hours.'),
    ).toBe('Students on probation cannot receive extra hours.');
    expect(stripRefs('Per the spec, a student may take at most 34 hours.')).toBe(
      'A student may take at most 34 hours.',
    );
    expect(
      stripRefs('The course is mandatory, as stated in the requirements sheet (REQ-061).'),
    ).toBe('The course is mandatory.');
    expect(stripRefs('According to the Excel sheet CSEN 301 comes first.')).toBe(
      'CSEN 301 comes first.',
    );
    // ordinary words are kept
    expect(stripRefs('The student meets the graduation requirements.')).toBe(
      'The student meets the graduation requirements.',
    );
  });

  it('cleans the model answer as a last guard', () => {
    const a = parseAnswer(
      JSON.stringify({
        verdict: 'no',
        answer: 'No. As mentioned in the project requirements (REQ-083), students on probation cannot receive extra hours.',
        reasons: [{ rule: 'REQ-059', detail: 'Per the requirements sheet, the allowance is 18 hours.' }],
        suggestion: 'See the project requirements for removals.',
      }),
    );
    expect(JSON.stringify(a)).not.toMatch(REQUIREMENT_TALK);
    expect(a.answer).toBe('No. Students on probation cannot receive extra hours.');
  });

  it('every proposal text and tool result is plain (warnings, blockers, reasons, summaries)', async () => {
    const { buildTools } = await import('../src/agents/scheduleAgent/tools.js');
    const cases = [
      makeFacts(),
      makeFacts({ allowance: 6, mandatory: ['CSEN 301', 'CSEN 501'] }),
      makeFacts({ allowance: 6, onProbation: true, mandatory: ['CSEN 301', 'CSEN 501'] }),
      makeFacts({ mandatory: [], removed: ['CSEN 301'] }),
      makeFacts({ allowance: 4, extraHours: [approvedExtraHours(['CSEN 601'], { paymentPending: true })] }),
      makeFacts({ bachelor: { allowedCodes: ['CSEN 601'], courseCodes: ['CSEN 601'], projectHours: 4 } }),
    ];
    for (const facts of cases) {
      const p = buildProposal(facts, { include: ['CSEN 401'], exclude: ['CSEN 301', 'CSEN 601'] });
      expect(JSON.stringify(p)).not.toMatch(REQUIREMENT_TALK);
      expect(templateSummary(p)).not.toMatch(REQUIREMENT_TALK);
      const tools = buildTools({ facts, pendingProposal: null, lastProposal: p, state: {} });
      for (const t of tools) {
        expect(t.description).not.toMatch(REQUIREMENT_TALK);
        const args = t.name === 'check_swap' ? { remove: 'CSEN 501', add: 'CSEN 401' } : { code: 'CSEN 401' };
        expect(String(await t.invoke(args))).not.toMatch(REQUIREMENT_TALK);
      }
    }
  });

  it('the source messages themselves carry no requirement numbers (comments and ref fields may)', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['engine.js', 'rules.js', 'tools.js', 'report.js']) {
      const source = readFileSync(new URL(`../src/agents/scheduleAgent/${file}`, import.meta.url), 'utf8');
      const offending = source
        .split(/\r?\n/)
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .filter((line) => /\(REQ-\d+/.test(line));
      expect(offending).toEqual([]);
    }
  });

  it('both prompts forbid pointing to the project requirements', () => {
    expect(systemPrompt({})).toMatch(/Never refer to the project requirements/);
  });

  it('an AI summary that points to the requirements is cleaned before it is shown', async () => {
    const p = buildProposal(makeFacts());
    setChatModelFactory(() =>
      fakeModel([
        new AIMessage(
          'I included CSEN 301 first, as mentioned in the project requirements (REQ-063). The schedule uses 30 of 30 allowed hours.',
        ),
      ]),
    );
    const summary = await writeSummary(p);
    expect(summary.text).not.toMatch(REQUIREMENT_TALK);
  });
});
