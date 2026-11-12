import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as myExtraHoursService from '../services/myExtraHours.service.js';

// GET /api/my-extra-hours/history: the student's payment and deferred-charge records, one page at a time (REQ-097).
export const listMyPaymentHistory = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const data = await myExtraHoursService.listMyPaymentHistory(req.user._id, { page, limit });
  res.json({ success: true, data });
});
