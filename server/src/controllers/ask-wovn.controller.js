import { asyncHandler } from '../utils/asyncHandler.js';
import { askWovn } from '../services/askWovn.service.js';

// Answer one user question with authenticated, read-only service tools.
export const ask = asyncHandler(async (req, res) => {
  const data = await askWovn(req.user, req.body.question);
  res.json({ success: true, data });
});
