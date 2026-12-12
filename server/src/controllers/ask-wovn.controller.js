import { asyncHandler } from '../utils/asyncHandler.js';
import { askWovn, confirmAskWovnAction } from '../services/askWovn.service.js';

// Answer one user question with bounded chat context and authenticated service tools.
export const ask = asyncHandler(async (req, res) => {
  const traceId = res.locals.askWovnTraceId;
  const data = await askWovn(req.user, req.body.question, req.body.history, traceId);
  res.json({ success: true, data });
});

// Apply an action only after the user separately confirms the exact preview.
export const confirm = asyncHandler(async (req, res) => {
  const data = await confirmAskWovnAction(req.user, req.body.token);
  res.json({ success: true, data });
});
