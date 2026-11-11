import { asyncHandler } from '../utils/asyncHandler.js';
import * as mandatoryRemovalService from '../services/mandatoryRemoval.service.js';

// POST /api/mandatory-removals (REQ-064): an advisor asks for a mandatory course to be removed
export const createRequest = asyncHandler(async (req, res) => {
  const data = await mandatoryRemovalService.createRemovalRequest(req.user, req.body);
  res.status(201).json({ success: true, data });
});
