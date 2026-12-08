import { asyncHandler } from '../utils/asyncHandler.js';
import * as service from '../services/advisorAvailability.service.js';

// Advisor office hours: works on req.user only, so an advisor reads and changes only their own availability.
export const getMine = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getMyAvailability(req.user) });
});

export const saveMine = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.saveMyAvailability(req.user, req.body) });
});
