import * as service from '../services/myGraduationPlan.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getMine = asyncHandler(async (req, res) => {
  const plan = await service.getMyAcceptedPlan(req.user);
  res.json({ success: true, data: { plan } });
});
