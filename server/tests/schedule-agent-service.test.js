import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AIMessage } from '@langchain/core/messages';
import AgentConversation from '../src/models/AgentConversation.js';
import { loadFacts } from '../src/agents/scheduleAgent/facts.js';
import { applyProposal } from '../src/agents/scheduleAgent/apply.js';
import { setChatModelFactory } from '../src/services/ai/llm.js';
import {
  parseAnswer,
  OUT_OF_SCOPE_TEXT,
  answerMessage,
} from '../src/agents/scheduleAgent/graph.js';
import * as service from '../src/services/scheduleAgent.service.js';
import { makeFacts } from './helpers/scheduleAgentFacts.js';

// Schedule agent (extra feature): the conversation flow with a FAKE model (no call to Google), the saved
// conversation, and the confirmation step. Draft writes are mocked: applyProposal is tested through its call.

vi.mock('../src/models/AgentConversation.js', () => ({
  default: { findOneAndUpdate: vi.fn(), findByIdAndUpdate: vi.fn() },
  MAX_SAVED_MESSAGES: 300,
}));
vi.mock('../src/agents/scheduleAgent/facts.js', () => ({ loadFacts: vi.fn() }));
vi.mock('../src/agents/scheduleAgent/apply.js', () => ({ applyProposal: vi.fn() }));
vi.mock('../src/services/advisingCourses.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  advisingStudentFor: vi.fn(async () => ({
    _id: 'st1',
    studentId: '64-10001',
    user: { fullName: 'Test Student' },
  })),
  termFor: vi.fn(async () => ({ _id: 't1', season: 'Spring', academicYear: '2026/2027' })),
}));
const gemini = vi.hoisted(() => ({ configured: true }));
vi.mock('../src/config/env.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, isGeminiConfigured: () => gemini.configured };
});

const viewer = { _id: 'adv1', role: 'advisor' };

// A fake chat model: returns the given replies in order (AIMessages, some with tool calls).
const fakeModel = (replies) => {
  const queue = [...replies];
  return {
    invoke: vi.fn(
      async () => queue.shift() ?? new AIMessage('{"verdict":"info","answer":"Done."}'),
    ),
  };
};

// The conversation document the mocked model returns: messages appended in memory.
let saved;
beforeEach(() => {
  vi.clearAllMocks();
  saved = { _id: 'conv1', messages: [], pendingAction: null, lastProposal: null };
  const facts = makeFacts();
  facts.raw.student = { ...facts.raw.student, user: { fullName: 'Test Student' } };
  facts.raw.term = { ...facts.raw.term, season: 'Spring', academicYear: '2026/2027' };
  loadFacts.mockResolvedValue(facts);
  AgentConversation.findOneAndUpdate.mockImplementation(async () => saved);
  AgentConversation.findByIdAndUpdate.mockImplementation(async (_id, update) => {
    saved = {
      ...saved,
      ...update.$set,
      messages: [
        ...saved.messages,
        ...update.$push.messages.$each.map((m, i) => ({
          _id: `m${saved.messages.length + i}`,
          ...m,
        })),
      ],
    };
    return saved;
  });
});
afterEach(() => {
  setChatModelFactory(null);
  gemini.configured = true;
  vi.restoreAllMocks();
});

describe('answers', () => {
  it('reads the structured answer and always uses the polite text out of scope', () => {
    expect(
      parseAnswer('{"verdict":"no","answer":"No.","reasons":[{"rule":"REQ-070","detail":"x"}]}'),
    ).toMatchObject({ verdict: 'no', reasons: [{ rule: 'Rule' }] });
    expect(parseAnswer('{"verdict":"out_of_scope","answer":"It is sunny"}').answer).toBe(
      OUT_OF_SCOPE_TEXT,
    );
    expect(parseAnswer('not json at all')).toMatchObject({
      verdict: 'info',
      answer: 'not json at all',
    });
  });

  it('runs the tools the model asks for, then answers (LangGraph loop)', async () => {
    const model = fakeModel([
      new AIMessage({
        content: '',
        tool_calls: [{ id: 'call1', name: 'check_course', args: { code: 'CSEN 401' } }],
      }),
      new AIMessage(
        '{"verdict":"no","answer":"CSEN 401 needs CSEN 301.","reasons":[{"rule":"REQ-070","detail":"prerequisite"}]}',
      ),
    ]);
    setChatModelFactory(() => model);
    const result = await answerMessage({
      facts: makeFacts(),
      history: [],
      text: 'Can the student take CSEN 401?',
    });
    // a "can X be taken" question runs the course check first (in code), then the model's own tool call
    expect(result.toolsUsed).toEqual(['explain_course', 'check_course']);
    expect(result.answer.verdict).toBe('no');
    // the second model call saw the tool result, which names the missing prerequisite
    const secondCall = model.invoke.mock.calls[1][0];
    expect(String(secondCall.at(-1).content)).toContain('CSEN 301');
  });
});

describe('history for the model', () => {
  it('leaves out messages with no text and always starts with the advisor (Gemini refuses an empty turn)', async () => {
    const { historyMessages } = await import('../src/agents/scheduleAgent/graph.js');
    const history = historyMessages([
      { role: 'agent', kind: 'proposal', text: 'An old proposal' },
      { role: 'advisor', kind: 'text', text: 'Remove CSEN 1004' },
      { role: 'agent', kind: 'proposal', text: '' },
      { role: 'agent', kind: 'answer', text: 'Done.' },
      { role: 'agent', kind: 'notice', text: 'Saved to the draft' },
    ]);
    expect(history.map((m) => m.content)).toEqual(['Remove CSEN 1004', 'Done.']);
    expect(history[0]._getType()).toBe('human');
  });
});

describe('conversation service', () => {
  it('saves the conversation as soon as the window opens', async () => {
    const view = await service.openConversation(viewer, '64-10001');
    expect(AgentConversation.findOneAndUpdate).toHaveBeenCalledWith(
      { advisor: 'adv1', student: 'st1', term: 't1' },
      expect.objectContaining({ $setOnInsert: expect.any(Object) }),
      expect.objectContaining({ upsert: true }),
    );
    expect(view).toMatchObject({ term: { label: 'Spring 2026/2027' }, messages: [] });
  });

  it('auto-build stores a proposal waiting for confirmation, with a summary even without the AI', async () => {
    setChatModelFactory(() => ({
      invoke: async () => {
        throw new Error('offline');
      },
    }));
    const view = await service.autoBuild(viewer, '64-10001');
    const proposal = view.messages.at(-1);
    expect(proposal.kind).toBe('proposal');
    expect(proposal.text).toMatch(/^I included the mandatory course CSEN 301/);
    expect(view.pendingAction).toMatchObject({ type: 'apply_proposal' });
    expect(saved.pendingAction.proposal.entries.length).toBeGreaterThan(0);
    expect(applyProposal).not.toHaveBeenCalled(); // nothing saved to the draft
  });

  it('a question that prepares no change keeps the change already waiting', async () => {
    saved.pendingAction = {
      id: 'keep-me',
      type: 'apply_proposal',
      summary: 'x',
      proposal: {
        status: 'complete',
        courses: [{ code: 'CSEN 301' }],
        hours: { used: 4 },
        entries: [1],
      },
    };
    setChatModelFactory(() =>
      fakeModel([new AIMessage('{"verdict":"info","answer":"CSEN 301 is mandatory."}')]),
    );
    const view = await service.sendMessage(viewer, '64-10001', 'Why is CSEN 301 there?');
    expect(view.pendingAction.id).toBe('keep-me');
    expect(view.messages.map((m) => m.role)).toEqual(['advisor', 'agent']);
  });

  it('an out-of-scope question gets the polite referral and prepares nothing', async () => {
    setChatModelFactory(() =>
      fakeModel([new AIMessage('{"verdict":"out_of_scope","answer":"Sunny"}')]),
    );
    const view = await service.sendMessage(viewer, '64-10001', 'What is the weather?');
    expect(view.messages.at(-1).data.answer.answer).toBe(OUT_OF_SCOPE_TEXT);
    expect(view.pendingAction).toBeNull();
  });

  it('confirming applies exactly the waiting proposal through the draft functions', async () => {
    const proposal = { term: { id: 't1' }, mandatoryCodes: ['CSEN 301'], entries: [] };
    saved.pendingAction = { id: 'a1', type: 'apply_proposal', summary: 'x', proposal };
    AgentConversation.findOneAndUpdate.mockImplementation(async (filter) =>
      filter['pendingAction.id'] ? { ...saved } : saved,
    );
    applyProposal.mockResolvedValue({ status: 'draft', courses: 3, creditHours: 12, issues: [] });
    const view = await service.decideAction(viewer, '64-10001', 'a1', 'confirm');
    expect(applyProposal).toHaveBeenCalledWith(viewer, '64-10001', proposal);
    expect(view.applied).toBe(true);
    expect(view.pendingAction).toBeNull();
    expect(view.messages.at(-1).text).toContain('Saved to the draft: 3 courses, 12 credit hours');
  });

  it('a second confirmation of the same change is refused (the first one claimed it)', async () => {
    saved.pendingAction = {
      id: 'a1',
      type: 'apply_proposal',
      summary: 'x',
      proposal: { term: { id: 't1' } },
    };
    AgentConversation.findOneAndUpdate.mockImplementation(async (filter) =>
      filter['pendingAction.id'] ? { pendingAction: null } : saved,
    );
    await expect(service.decideAction(viewer, '64-10001', 'a1', 'confirm')).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(applyProposal).not.toHaveBeenCalled();
  });

  it('says "Not saved" only when nothing was written, and reports a partial save as it is', async () => {
    const { ApiError } = await import('../src/utils/ApiError.js');
    saved.pendingAction = {
      id: 'a1',
      type: 'apply_proposal',
      summary: 'x',
      proposal: { term: { id: 't1' } },
    };
    AgentConversation.findOneAndUpdate.mockImplementation(async (filter) =>
      filter['pendingAction.id'] ? { ...saved } : saved,
    );
    applyProposal.mockRejectedValue(ApiError.conflict('A slot ran out of seats'));
    await expect(service.decideAction(viewer, '64-10001', 'a1', 'confirm')).rejects.toBeTruthy();
    expect(saved.messages.at(-1).text).toBe('Not saved: A slot ran out of seats');

    saved.pendingAction = {
      id: 'a2',
      type: 'apply_proposal',
      summary: 'x',
      proposal: { term: { id: 't1' } },
    };
    const partial = ApiError.conflict('Only part of the change was saved: a slot ran out of seats');
    partial.partial = true;
    applyProposal.mockRejectedValue(partial);
    await expect(service.decideAction(viewer, '64-10001', 'a2', 'confirm')).rejects.toBeTruthy();
    expect(saved.messages.at(-1).text).toBe(partial.message);
  });

  it('never keeps a proposal the draft editor would refuse as the change to confirm', async () => {
    setChatModelFactory(() => ({
      invoke: async () => {
        throw new Error('offline');
      },
    }));
    const facts = makeFacts({ bachelor: { allowedCodes: [], courseCodes: [], projectHours: 4 } });
    facts.raw.student = { ...facts.raw.student, user: { fullName: 'Test Student' } };
    facts.raw.term = { ...facts.raw.term, season: 'Spring', academicYear: '2026/2027' };
    loadFacts.mockResolvedValue(facts);
    const view = await service.autoBuild(viewer, '64-10001');
    expect(view.pendingAction).toBeNull(); // nothing could be added: nothing to confirm
  });

  it('refuses to confirm a change that is no longer waiting', async () => {
    saved.pendingAction = { id: 'a1', type: 'apply_proposal', summary: 'x', proposal: {} };
    await expect(
      service.decideAction(viewer, '64-10001', 'other', 'confirm'),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(applyProposal).not.toHaveBeenCalled();
  });

  it('cancelling saves nothing', async () => {
    saved.pendingAction = { id: 'a1', type: 'apply_proposal', summary: 'x', proposal: {} };
    const view = await service.decideAction(viewer, '64-10001', 'a1', 'cancel');
    expect(view.applied).toBe(false);
    expect(applyProposal).not.toHaveBeenCalled();
  });
});

describe('sendMessage when the model cannot answer', () => {
  it('answers 503 when the Gemini key is missing, before loading or saving anything', async () => {
    gemini.configured = false;
    await expect(
      service.sendMessage(viewer, '64-10001', 'Can the student take CSEN 401?'),
    ).rejects.toMatchObject({
      statusCode: 503,
      message: 'The schedule agent is not set up: a Gemini API key is missing on the server',
    });
    expect(loadFacts).not.toHaveBeenCalled();
    expect(AgentConversation.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('answers 503 when the model times out, and saves nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const timeout = Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' });
    setChatModelFactory(() => ({ invoke: vi.fn(async () => Promise.reject(timeout)) }));
    await expect(
      service.sendMessage(viewer, '64-10001', 'What does the student still need?'),
    ).rejects.toMatchObject({
      statusCode: 503,
      message: 'The agent took too long to answer. Please try again.',
    });
    expect(AgentConversation.findByIdAndUpdate).not.toHaveBeenCalled();
  });
});
