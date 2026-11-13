import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import {
  getSlotChangeReview as getSlotChangeReviewService,
  listSlotChangeReviews as listSlotChangeReviewsService,
} from '../services/slotChangeReview.service.js';

// GET /api/slot-change-reviews?q=&page=&limit=: staff-visible requests, optionally searched (REQ-043/044).
export const listSlotChangeReviews = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await listSlotChangeReviewsService(req.user, { q: req.query.q, page, limit });
  res.json({ success: true, data: { items, meta } });
});

// GET /api/slot-change-reviews/:id: one request visible to the current staff member (REQ-046).
export const getSlotChangeReview = asyncHandler(async (req, res) => {
  const data = await getSlotChangeReviewService(req.user, req.params.id);
  res.json({ success: true, data });
});
