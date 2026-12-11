import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

// Schedule agent (extra feature): the persistent conversation of ONE advisor about ONE advising student in ONE term.
// It is created the moment the advisor opens the agent window, and every message is appended, so the advisor finds the
// whole conversation again later. `pendingAction` is a draft change the agent prepared that waits for the advisor's
// Confirm; `lastProposal` is the latest proposal, so "why did you pick that?" can refer to it.

export const AGENT_MESSAGE_ROLES = ['advisor', 'agent'];
// text: a typed message; answer: a structured agent answer; proposal: a proposed draft; notice: what happened
export const AGENT_MESSAGE_KINDS = ['text', 'answer', 'proposal', 'notice'];
export const MAX_SAVED_MESSAGES = 100; // proposal messages hold a whole proposal, so the cap is kept low

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: AGENT_MESSAGE_ROLES, required: true },
    kind: { type: String, enum: AGENT_MESSAGE_KINDS, default: 'text' },
    text: { type: String, default: '', maxlength: 8000 },
    data: { type: Mixed, default: null }, // the structured answer or the proposal
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const agentConversationSchema = new mongoose.Schema(
  {
    advisor: { type: ObjectId, ref: 'User', required: true },
    student: { type: ObjectId, ref: 'Student', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    messages: { type: [messageSchema], default: [] },
    pendingAction: { type: Mixed, default: null }, // { id, type, summary, proposal, createdAt }
    lastProposal: { type: Mixed, default: null },
  },
  { timestamps: true, minimize: false },
);

// One conversation per advisor, student and term.
agentConversationSchema.index({ advisor: 1, student: 1, term: 1 }, { unique: true });

export default mongoose.model('AgentConversation', agentConversationSchema);
