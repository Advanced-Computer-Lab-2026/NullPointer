import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/scheduleActivity.service.js';

// GET /api/schedule-activity (REQ-123/124): one page of processing and reopening history
export const list = asyncHandler(async (req, res) => {
  const data = await service.listScheduleActivity(req.query, parsePage(req.query));
  res.json({ success: true, data }); // { items, meta, student? }
});
