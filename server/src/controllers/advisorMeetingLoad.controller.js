import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/advisorMeetingLoad.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { from, to } = req.query;
  res.json({
    success: true,
    data: await service.getAdvisorMeetingLoad({ from, to, page, limit }),
  });
});
