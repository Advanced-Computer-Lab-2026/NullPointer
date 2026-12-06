import { describe, it, expect } from 'vitest';
import { plain, stripRefs } from '../src/agents/scheduleAgent/plain.js';
import { parseAnswer } from '../src/agents/scheduleAgent/graph.js';
import { buildProposal } from '../src/agents/scheduleAgent/engine.js';
import { makeFacts } from './helpers/scheduleAgentFacts.js';

// Schedule agent (extra feature): the advisor reads the rule explained, never a requirement number.

describe('no requirement numbers in the agent text', () => {
  it('removes references and keeps the sentence', () => {
    expect(stripRefs('Students on probation cannot receive extra hours (REQ-059, REQ-083)')).toBe(
      'Students on probation cannot receive extra hours',
    );
    expect(stripRefs('Request 4 extra hours (REQ-083); the Coordinator decides')).toBe(
      'Request 4 extra hours; the Coordinator decides',
    );
  });

  it('cleans every text of a value and drops ref fields', () => {
    const value = plain({ ref: 'REQ-063', list: [{ message: 'Too many hours (REQ-063)' }] });
    expect(value).toEqual({ list: [{ message: 'Too many hours' }] });
  });

  it('cleans the answer of the model, including the rule name', () => {
    const a = parseAnswer(
      JSON.stringify({
        verdict: 'no',
        answer: 'No (REQ-070).',
        reasons: [{ rule: 'REQ-070', detail: 'Needs CSEN 601 first (REQ-070)' }],
        suggestion: 'See REQ-083',
      }),
    );
    expect(JSON.stringify(a)).not.toMatch(/REQ/);
  });

  it('builds a proposal with no requirement number anywhere', () => {
    const p = buildProposal(makeFacts({ allowance: 2 }));
    expect(JSON.stringify(p)).not.toMatch(/REQ-/);
  });
});
