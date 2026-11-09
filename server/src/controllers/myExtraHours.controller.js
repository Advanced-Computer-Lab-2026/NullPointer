import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as myExtraHoursService from '../services/myExtraHours.service.js';

// GET /api/my-extra-hours: the student's approved extra-hours requests, one page at a time (REQ-088).
export const listMyRequests = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const data = await myExtraHoursService.listMyApprovedRequests(req.user._id, { page, limit });
  res.json({ success: true, data });
});

// GET /api/my-extra-hours/:id: one approved request with its courses and costs (REQ-088).
export const getMyRequest = asyncHandler(async (req, res) => {
  const data = await myExtraHoursService.getMyApprovedRequest(req.user._id, req.params.id);
  res.json({ success: true, data });
});

// GET /api/my-extra-hours/history: the student's payment and deferred-charge records, one page at a time (REQ-097).
export const listMyPaymentHistory = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const data = await myExtraHoursService.listMyPaymentHistory(req.user._id, { page, limit });
  res.json({ success: true, data });
});
