import { randomUUID } from 'node:crypto';
import AgentConversation, { MAX_SAVED_MESSAGES } from '../models/AgentConversation.js';
import { ApiError } from '../utils/ApiError.js';
import { env, isGeminiConfigured } from '../config/env.js';
import { advisingStudentFor, termFor } from './advisingCourses.service.js';
import { stripRefs } from '../agents/scheduleAgent/plain.js';
import { loadFacts } from '../agents/scheduleAgent/facts.js';
import { buildProposal } from '../agents/scheduleAgent/engine.js';
import { writeSummary } from '../agents/scheduleAgent/report.js';
import { answerMessage } from '../agents/scheduleAgent/graph.js';
import { applyProposal } from '../agents/scheduleAgent/apply.js';

// Schedule agent (extra feature, Advisor only): one-click automatic draft, a persistent conversation about one
// advising student's schedule, and draft changes that are saved only after the advisor confirms them.
// The agent never marks a schedule ready, processes or reopens it, and never sends requests.

const idOf = (value) => String(value?._id ?? value ?? '');

// The student and term of a conversation (also checks the advisor is assigned to the student, 403 otherwise).
async function subjectOf(viewer, studentId) {
  const student = await advisingStudentFor(viewer, studentId);
  const term = await termFor();
  if (!term) throw ApiError.notFound('No academic term is open for advising');
  return { student, term };
}

// The conversation, created now if it does not exist yet (saved as soon as the window opens).
async function openOrCreate(viewer, student, term) {
  return AgentConversation.findOneAndUpdate(
    { advisor: viewer._id, student: student._id, term: term._id },
    { $setOnInsert: { advisor: viewer._id, student: student._id, term: term._id, messages: [] } },
    { upsert: true, returnDocument: 'after', lean: true },
  );
}

// A pending action as the window shows it (without the full proposal, which is in the proposal message).
const actionView = (action) =>
  action
    ? {
        id: action.id,
        type: action.type,
        summary: action.summary,
        removedCodes: action.removedCodes ?? [],
        createdAt: action.createdAt,
      }
    : null;

// One saved message as the window shows it.
const messageView = (m) => ({
  id: idOf(m),
  role: m.role,
  kind: m.kind,
  text: m.text,
  data: m.data ?? null,
  createdAt: m.createdAt,
});

// The conversation as the window shows it: the messages, the change waiting for confirmation, and whether the AI is set up.
function conversationView(conversation, student, term) {
  return {
    id: idOf(conversation),
    student: { studentId: student.studentId, fullName: student.user?.fullName ?? '' },
    term: { id: idOf(term), label: `${term.season} ${term.academicYear}` },
    agentAvailable: isGeminiConfigured(),
    model: isGeminiConfigured() ? env.gemini.model : null,
    messages: (conversation.messages ?? []).map(messageView),
    pendingAction: actionView(conversation.pendingAction),
  };
}

// Appends messages (keeping the latest MAX_SAVED_MESSAGES) and sets other fields, in one write.
async function append(conversationId, messages, set = {}) {
  const stamped = messages.map((m) => ({ createdAt: new Date(), ...m }));
  return AgentConversation.findByIdAndUpdate(
    conversationId,
    { $push: { messages: { $each: stamped, $slice: -MAX_SAVED_MESSAGES } }, $set: set },
    { returnDocument: 'after', lean: true },
  );
}

// The proposal's issues that mean the draft editor would refuse to save it: such a proposal is shown, never applied.
const UNSAVABLE_ISSUES = ['BACHELOR_TERM', 'CLASH'];

// The pending action for a proposal that changes the draft, or null when there is nothing to apply.
function pendingFor(proposal, kind) {
  if (proposal.issues?.some((i) => UNSAVABLE_ISSUES.includes(i.code))) return null;
  const changes = proposal.entries.length || proposal.removedCodes.length;
  if (!changes) return null;
  const count = proposal.courses.length;
  const removal = proposal.removedCodes.length
    ? ` and remove ${proposal.removedCodes.join(', ')} from the draft`
    : '';
  const what = kind === 'changes' ? 'Apply these changes to the draft' : 'Apply the proposed draft';
  return {
    id: randomUUID(),
    type: 'apply_proposal',
    summary: `${what} (${count} course${count === 1 ? '' : 's'}, ${proposal.hours.used} hours${removal})`,
    removedCodes: proposal.removedCodes,
    proposal,
    createdAt: new Date(),
  };
}

// GET: opens (or creates) the conversation of this advisor about this student for the open term.
export async function openConversation(viewer, studentId) {
  const { student, term } = await subjectOf(viewer, studentId);
  const conversation = await openOrCreate(viewer, student, term);
  return conversationView(conversation, student, term);
}

// DELETE: clears the conversation's messages and any pending action (the conversation itself stays).
export async function clearConversation(viewer, studentId) {
  const { student, term } = await subjectOf(viewer, studentId);
  const conversation = await AgentConversation.findOneAndUpdate(
    { advisor: viewer._id, student: student._id, term: term._id },
    { $set: { messages: [], pendingAction: null, lastProposal: null } },
    { upsert: true, returnDocument: 'after', lean: true },
  );
  return conversationView(conversation, student, term);
}

/**
 * POST auto-build: the one-click proposal. Plain code builds it (always legal); the report-writer sub-agent words
 * the summary. Nothing is saved to the draft: the proposal waits for the advisor's Confirm.
 */
export async function autoBuild(viewer, studentId) {
  const facts = await loadFacts(viewer, studentId);
  if (facts.schedule && !facts.schedule.isEditable) {
    throw ApiError.conflict(
      'This schedule is no longer a draft that can be edited, so it cannot be built automatically',
    );
  }
  if (!facts.schedule && !facts.canCreateDraft) {
    throw ApiError.forbidden(
      `The advising deadline for ${facts.term.label} has passed. A draft can no longer be created`,
    );
  }
  const proposal = buildProposal(facts, { fillEligible: true });
  const summary = await writeSummary(proposal);
  const conversation = await openOrCreate(viewer, facts.raw.student, facts.raw.term);
  const pending = pendingFor(proposal, 'auto_build');
  const saved = await append(
    conversation._id,
    [
      { role: 'advisor', kind: 'notice', text: 'Asked for an automatic draft' },
      {
        role: 'agent',
        kind: 'proposal',
        text: summary.text,
        data: { proposal, summarySource: summary.source },
      },
    ],
    { pendingAction: pending, lastProposal: proposal },
  );
  return conversationView(saved, facts.raw.student, facts.raw.term);
}

/**
 * POST message: the advisor's question or request. The central agent answers with the tools; if it prepared draft
 * changes, they become the pending action (still to confirm).
 */
export async function sendMessage(viewer, studentId, text) {
  if (!isGeminiConfigured()) {
    throw new ApiError(
      503,
      'The schedule agent is not set up: a Gemini API key is missing on the server',
    );
  }
  const facts = await loadFacts(viewer, studentId);
  const conversation = await openOrCreate(viewer, facts.raw.student, facts.raw.term);

  let result;
  try {
    result = await answerMessage({
      facts,
      history: conversation.messages ?? [],
      text,
      lastProposal: conversation.lastProposal,
      pendingProposal: conversation.pendingAction?.proposal ?? null,
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    console.error('schedule agent: the model call failed:', err?.name, err?.message); // never the key
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new ApiError(
      503,
      timedOut
        ? 'The agent took too long to answer. Please try again.'
        : 'The agent could not answer right now. Please try again in a moment.',
    );
  }

  const messages = [{ role: 'advisor', kind: 'text', text }];
  const set = {};
  if (result.proposal) {
    const pending = pendingFor(result.proposal, result.proposalKind);
    messages.push({
      role: 'agent',
      kind: 'answer',
      text: result.answer.answer,
      data: { answer: result.answer, toolsUsed: result.toolsUsed },
    });
    messages.push({
      role: 'agent',
      kind: 'proposal',
      text: pending
        ? pending.summary
        : 'A proposal is ready for your review. It changes nothing in the draft.',
      data: { proposal: result.proposal, kind: result.proposalKind },
    });
    set.lastProposal = result.proposal;
    // a proposal that changes nothing does not replace the one already waiting for confirmation
    if (pending) set.pendingAction = pending;
  } else {
    messages.push({
      role: 'agent',
      kind: 'answer',
      text: result.answer.answer,
      data: { answer: result.answer, toolsUsed: result.toolsUsed },
    });
  }
  const saved = await append(conversation._id, messages, set);
  return conversationView(saved, facts.raw.student, facts.raw.term);
}

/**
 * POST action decision: the advisor confirms or cancels the pending draft change. Confirming saves it through the
 * draft editor's own functions (seats, rules and transactions included).
 */
export async function decideAction(viewer, studentId, actionId, decision) {
  const { student, term } = await subjectOf(viewer, studentId);
  const conversation = await openOrCreate(viewer, student, term);
  const action = conversation.pendingAction;
  if (!action || action.id !== actionId) {
    throw ApiError.conflict(
      'This change is no longer waiting for confirmation. Ask the agent again',
    );
  }
  // Claim the change first, in one atomic step: a second confirmation of the same change finds it gone.
  const claimed = await AgentConversation.findOneAndUpdate(
    { _id: conversation._id, 'pendingAction.id': actionId },
    { $set: { pendingAction: null } },
    { returnDocument: 'before', lean: true },
  );
  if (!claimed?.pendingAction) {
    throw ApiError.conflict('This change was already confirmed or cancelled');
  }

  if (decision === 'cancel') {
    const saved = await append(
      conversation._id,
      [{ role: 'agent', kind: 'notice', text: 'Change cancelled. Nothing was saved.' }],
      { pendingAction: null },
    );
    return { ...conversationView(saved, student, term), applied: false };
  }

  let outcome;
  try {
    outcome = await applyProposal(viewer, studentId, claimed.pendingAction.proposal);
  } catch (err) {
    const message = stripRefs(
      err instanceof ApiError ? err.message : 'The change could not be saved.',
    );
    // "Not saved" only when nothing was written; a change that stopped half way says so in its own message
    await append(
      conversation._id,
      [{ role: 'agent', kind: 'notice', text: err?.partial ? message : `Not saved: ${message}` }],
      { pendingAction: null },
    );
    throw err;
  }
  const remaining = outcome.issues.length
    ? ` ${outcome.issues.length} issue${outcome.issues.length === 1 ? '' : 's'} still to fix before it can be marked ready.`
    : ' It can now be checked and marked ready for review.';
  const saved = await append(
    conversation._id,
    [
      {
        role: 'agent',
        kind: 'notice',
        text: `Saved to the draft: ${outcome.courses ?? 0} courses, ${outcome.creditHours ?? 0} credit hours.${remaining}`,
      },
    ],
    { pendingAction: null },
  );
  return { ...conversationView(saved, student, term), applied: true };
}
