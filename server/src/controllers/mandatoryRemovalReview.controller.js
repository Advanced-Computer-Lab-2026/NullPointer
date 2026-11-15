import { asyncHandler } from '../utils/asyncHandler.js';
import { decideRemovalRequest, getRemovalRequest } from '../services/mandatoryRemovalReview.service.js';

// GET /api/mandatory-removals/:id (REQ-068): the details of one removal request
export const getRequest = asyncHandler(async (req, res) => {
  const data = await getRemovalRequest(req.user, req.params.id);
  res.json({ success: true, data });
});

// POST /api/mandatory-removals/:id/decision (REQ-069): approve or reject it, with a response note
export const decideRequest = asyncHandler(async (req, res) => {
  const data = await decideRemovalRequest(req.user, req.params.id, req.body);
  res.json({ success: true, data });
});
