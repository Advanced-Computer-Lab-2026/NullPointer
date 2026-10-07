import { asyncHandler } from '../utils/asyncHandler.js';
import * as preferenceService from '../services/preference.service.js';

// GET /api/preferences/me (REQ-057): my latest scheduling preferences for the term being advised
export const getMine = asyncHandler(async (req, res) => {
  const data = await preferenceService.getMyPreferences(req.user, { termId: req.query.termId });
  res.json({ success: true, data });
});

// PUT /api/preferences/me (REQ-057): submit or update my scheduling preferences before the advising deadline
export const saveMine = asyncHandler(async (req, res) => {
  const data = await preferenceService.saveMyPreferences(req.user, req.body);
  res.json({ success: true, data });
});
