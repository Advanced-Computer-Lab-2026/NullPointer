import { describe, it, expect, vi, beforeEach } from 'vitest';
import { applyProposal } from '../src/agents/scheduleAgent/apply.js';
import { buildProposal } from '../src/agents/scheduleAgent/engine.js';
import { loadFacts } from '../src/agents/scheduleAgent/facts.js';
import { createDraft, saveDraft } from '../src/services/advisingSchedule.service.js';
import { saveMandatoryCourses } from '../src/services/advisingCourses.service.js';
import { addCourseToDraft, removeCourseFromDraft } from '../src/services/draftCourses.service.js';
import { ApiError } from '../src/utils/ApiError.js';
import { makeFacts } from './helpers/scheduleAgentFacts.js';

// Schedule agent (extra feature): saving a confirmed proposal. It writes only through the draft editor's own functions,
// checks everything it can BEFORE the first write, and says plainly when a change stopped half way. All writes are mocked.

vi.mock('../src/agents/scheduleAgent/facts.js', () => ({ loadFacts: vi.fn() }));
vi.mock('../src/services/advisingSchedule.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createDraft: vi.fn(async () => ({})),
  saveDraft: vi.fn(async () => ({
    schedule: { status: 'draft' },
    registered: { courseCount: 3, totalCreditHours: 10 },
    readiness: { issues: [] },
  })),
}));
vi.mock('../src/services/advisingCourses.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  saveMandatoryCourses: vi.fn(async () => ({})),
}));
vi.mock('../src/services/draftCourses.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  addCourseToDraft: vi.fn(async () => ({})),
  removeCourseFromDraft: vi.fn(async () => ({})),
}));

const viewer = { _id: 'adv1', role: 'advisor' };

// A schedule (draft) holding the given course codes, with their first slot picked.
const draftWith = (codes, extra = {}) => {
  const facts = makeFacts(extra.options ?? {});
  const entries = codes.map((code) => {
    const offering = facts.offeringsByCode.get(code.toLowerCase());
    const slot = offering.slots[0];
    return {
      offeringId: offering.offeringId,
      slotId: slot.id,
      week: null,
      courseCode: code,
      slotType: slot.type,
    };
  });
  facts.schedule = {
    id: 's1',
    status: 'draft',
    isEditable: true,
    version: '2026-12-01T10:00:00.000Z',
    entries,
    mandatoryCourses: extra.mandatory ?? [],
    addedCourses: extra.added ?? [],
  };
  facts.canCreateDraft = false;
  return facts;
};

beforeEach(() => vi.clearAllMocks());

describe('applying a proposal', () => {
  it('creates the draft when there is none, then chooses the mandatory courses, adds the others and saves the slots, in that order', async () => {
    const facts = makeFacts();
    loadFacts.mockResolvedValue(facts);
    const proposal = buildProposal(facts);
    const order = [];
    createDraft.mockImplementation(async () => order.push('create'));
    saveMandatoryCourses.mockImplementation(async () => order.push('mandatory'));
    addCourseToDraft.mockImplementation(async () => order.push('add'));
    saveDraft.mockImplementation(async () => {
      order.push('slots');
      return {
        schedule: { status: 'draft' },
        registered: { courseCount: 3, totalCreditHours: 10 },
        readiness: { issues: [] },
      };
    });
    const result = await applyProposal(viewer, '64-10001', proposal);
    expect(order[0]).toBe('create');
    expect(order.indexOf('mandatory')).toBeLessThan(order.indexOf('add'));
    expect(order.at(-1)).toBe('slots');
    expect(saveMandatoryCourses).toHaveBeenCalledWith(viewer, '64-10001', {
      termId: proposal.term.id,
      courseCodes: ['CSEN 301'],
    });
    expect(saveDraft.mock.calls[0][2].entries).toHaveLength(proposal.entries.length);
    expect(result).toMatchObject({ status: 'draft', courses: 3, creditHours: 10 });
  });

  it('refuses, before any write, when the draft changed since the proposal was built (a course added meanwhile)', async () => {
    const before = draftWith(['CSEN 301']);
    const proposal = buildProposal(before);
    const after = draftWith(['CSEN 301', 'HUMA 101']); // the advisor added HUMA 101 in the courses panel meanwhile
    loadFacts.mockResolvedValue(after);
    await expect(applyProposal(viewer, '64-10001', proposal)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(removeCourseFromDraft).not.toHaveBeenCalled();
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('refuses when a draft was created after the proposal (the proposal had none)', async () => {
    const proposal = buildProposal(makeFacts());
    loadFacts.mockResolvedValue(draftWith([]));
    await expect(applyProposal(viewer, '64-10001', proposal)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('refuses a schedule that can no longer be edited, and a draft that cannot be created after the deadline', async () => {
    const facts = draftWith(['CSEN 301']);
    const proposal = buildProposal(facts);
    loadFacts.mockResolvedValue({ ...facts, schedule: { ...facts.schedule, isEditable: false } });
    await expect(applyProposal(viewer, '64-10001', proposal)).rejects.toMatchObject({
      statusCode: 409,
    });
    const none = makeFacts();
    const create = buildProposal(none);
    loadFacts.mockResolvedValue({ ...none, canCreateDraft: false });
    await expect(applyProposal(viewer, '64-10001', create)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('refuses, before any write, when a slot of the proposal ran out of seats', async () => {
    const facts = makeFacts();
    const proposal = buildProposal(facts);
    const full = makeFacts();
    for (const o of full.offeringsByCode.values()) for (const s of o.slots) s.remaining = 0;
    loadFacts.mockResolvedValue(full);
    await expect(applyProposal(viewer, '64-10001', proposal)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('refuses when a mandatory course of the proposal is no longer mandatory', async () => {
    const facts = makeFacts();
    const proposal = buildProposal(facts);
    loadFacts.mockResolvedValue(makeFacts({ mandatory: [] }));
    await expect(applyProposal(viewer, '64-10001', proposal)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('removes exactly the courses the proposal lists, and never a mandatory one', async () => {
    const facts = draftWith(['CSEN 301', 'CSEN 501'], {
      added: ['CSEN 501'],
      mandatory: ['CSEN 301'],
    });
    const proposal = buildProposal(facts, {
      exclude: ['CSEN 501', 'CSEN 301'],
      fillEligible: false,
    });
    expect(proposal.removedCodes).toEqual(['CSEN 501']);
    loadFacts.mockResolvedValue(facts);
    await applyProposal(viewer, '64-10001', proposal);
    expect(removeCourseFromDraft).toHaveBeenCalledTimes(1);
    expect(removeCourseFromDraft).toHaveBeenCalledWith(viewer, '64-10001', 'CSEN 501', {
      termId: proposal.term.id,
    });
  });

  it('says plainly that only part was saved when a step fails after the first write', async () => {
    const facts = makeFacts();
    const proposal = buildProposal(facts);
    loadFacts.mockResolvedValue(facts);
    saveDraft.mockRejectedValue(ApiError.conflict('A slot has no seats left'));
    const error = await applyProposal(viewer, '64-10001', proposal).catch((e) => e);
    expect(error.partial).toBe(true);
    expect(error.message).toContain('Only part of the change was saved');
    expect(error.message).toContain('A slot has no seats left');
  });

  it('does not add again a kept course that is in the draft only through its saved slots', async () => {
    // HUMA 101 has a saved slot but is not listed in addedCourses (a draft saved before courses were listed)
    const facts = draftWith(['CSEN 301', 'HUMA 101'], { mandatory: ['CSEN 301'], added: [] });
    const proposal = buildProposal(facts, { fillEligible: false });
    expect(proposal.courses.find((c) => c.code === 'HUMA 101')).toMatchObject({ kind: 'kept' });
    expect(proposal.addedCodes).toContain('HUMA 101');
    loadFacts.mockResolvedValue(facts);
    saveMandatoryCourses.mockResolvedValue({});
    saveDraft.mockResolvedValue({
      schedule: { status: 'draft' },
      registered: { courseCount: 2, totalCreditHours: 6 },
      readiness: { issues: [] },
    });
    // the real draft editor refuses a course that is already in the draft
    addCourseToDraft.mockRejectedValue(ApiError.conflict('HUMA 101 is already in the draft'));

    const result = await applyProposal(viewer, '64-10001', proposal);
    expect(addCourseToDraft).not.toHaveBeenCalled();
    expect(saveMandatoryCourses).toHaveBeenCalledTimes(1);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'draft', courses: 2, creditHours: 6 });
  });

  it('does not call a failure partial when nothing was written yet', async () => {
    const facts = draftWith(['CSEN 301'], { mandatory: ['CSEN 301'] });
    const proposal = buildProposal(facts);
    loadFacts.mockResolvedValue(facts);
    saveMandatoryCourses.mockRejectedValue(ApiError.badRequest('not mandatory'));
    const error = await applyProposal(viewer, '64-10001', proposal).catch((e) => e);
    expect(error.partial).toBeUndefined();
  });
});
