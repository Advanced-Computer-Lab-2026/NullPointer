import { asyncHandler } from '../utils/asyncHandler.js';
import * as scheduleAgentService from '../services/scheduleAgent.service.js';

// Schedule agent (extra feature, Advisor only). Thin controllers: the service does the work.

// GET /api/schedule-agent/students/:studentId/conversation: opens (creates if needed) the saved conversation.
export const openConversation = asyncHandler(async (req, res) => {
  const data = await scheduleAgentService.openConversation(req.user, req.params.studentId);
  res.json({ success: true, data });
});

// DELETE /api/schedule-agent/students/:studentId/conversation: clears the messages.
export const clearConversation = asyncHandler(async (req, res) => {
  const data = await scheduleAgentService.clearConversation(req.user, req.params.studentId);
  res.json({ success: true, data });
});

// POST /api/schedule-agent/students/:studentId/auto-build: the one-click proposal (nothing saved yet).
export const autoBuild = asyncHandler(async (req, res) => {
  const data = await scheduleAgentService.autoBuild(req.user, req.params.studentId);
  res.json({ success: true, data });
});

// POST /api/schedule-agent/students/:studentId/messages { text }: asks the agent.
export const sendMessage = asyncHandler(async (req, res) => {
  const data = await scheduleAgentService.sendMessage(
    req.user,
    req.params.studentId,
    req.body.text,
  );
  res.json({ success: true, data });
});

// POST /api/schedule-agent/students/:studentId/actions/:actionId { decision }: confirms or cancels a draft change.
export const decideAction = asyncHandler(async (req, res) => {
  const data = await scheduleAgentService.decideAction(
    req.user,
    req.params.studentId,
    req.params.actionId,
    req.body.decision,
  );
  res.json({ success: true, data });
});
