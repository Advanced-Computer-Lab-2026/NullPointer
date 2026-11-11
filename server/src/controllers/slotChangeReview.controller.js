import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import { listSlotChangeReviews as listSlotChangeReviewsService } from '../services/slotChangeReview.service.js';

// GET /api/slot-change-reviews?page=&limit=: requests visible to the advisor or coordinator (REQ-043).
export const listSlotChangeReviews = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await listSlotChangeReviewsService(req.user, { page, limit });
  res.json({ success: true, data: { items, meta } });
});
