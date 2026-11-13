import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import { listSlotChangeReviews as listSlotChangeReviewsService } from '../services/slotChangeReview.service.js';

// GET /api/slot-change-reviews?q=&page=&limit=: staff-visible requests, optionally searched (REQ-043/044).
export const listSlotChangeReviews = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await listSlotChangeReviewsService(req.user, { q: req.query.q, page, limit });
  res.json({ success: true, data: { items, meta } });
});
