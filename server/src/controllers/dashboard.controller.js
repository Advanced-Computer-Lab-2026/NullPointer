import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/dashboard.service.js';

// GET /api/dashboard/pending-work (REQ-122): totals and groupings of pending work
export const pendingWork = asyncHandler(async (_req, res) => {
  const data = await service.getPendingWorkSummary();
  res.json({ success: true, data });
});

// GET /api/dashboard/pending-work/students (REQ-122): the students behind the numbers, one page
export const pendingWorkStudents = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listPendingWorkStudents(req.query, parsePage(req.query));
  res.json({ success: true, data: { items, meta } });
});
