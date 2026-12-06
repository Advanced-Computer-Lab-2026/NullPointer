import http from './http';

// Schedule agent (extra feature, Advisor only). Every call returns the conversation:
// { id, student, term, agentAvailable, model, messages: [{ id, role, kind, text, data, createdAt }], pendingAction }
const base = (studentId) => `/schedule-agent/students/${encodeURIComponent(studentId)}`;

// Opens the saved conversation about this student (created on the server the first time).
export const getConversation = (studentId) =>
  http.get(`${base(studentId)}/conversation`).then((res) => res.data.data);

// Clears the conversation's messages.
export const clearConversation = (studentId) =>
  http.delete(`${base(studentId)}/conversation`).then((res) => res.data.data);

// The one-click automatic draft: a proposal that waits for confirmation (nothing is saved yet).
export const autoBuildDraft = (studentId) =>
  http.post(`${base(studentId)}/auto-build`, {}).then((res) => res.data.data);

// Asks the agent a question about this student's schedule.
export const askAgent = (studentId, text) =>
  http.post(`${base(studentId)}/messages`, { text }).then((res) => res.data.data);

// Confirms or cancels the change the agent prepared. Confirming saves it to the draft. -> conversation + { applied }
export const decideAgentAction = (studentId, actionId, decision) =>
  http
    .post(`${base(studentId)}/actions/${encodeURIComponent(actionId)}`, { decision })
    .then((res) => res.data.data);
