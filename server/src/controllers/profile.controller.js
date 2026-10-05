import { asyncHandler } from '../utils/asyncHandler.js';
import * as profileService from '../services/profile.service.js';

// REQ-004
export const getMine = asyncHandler(async (req, res) => {
  const profile = await profileService.getMyProfile(req.user);
  res.json({ success: true, data: profile });
});
