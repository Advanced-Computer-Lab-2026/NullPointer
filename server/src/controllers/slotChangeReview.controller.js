import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import { listSlotChangeReviews as listSlotChangeReviewsService } from '../services/slotChangeReview.service.js';

// GET /api/slot-change-reviews?q=&status=&advisorId=&courseCode=&submittedOn=&page=&limit=: staff list filters.
export const listSlotChangeReviews = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await listSlotChangeReviewsService(req.user, {
    q: req.query.q,
    status: req.query.status,
    advisorId: req.query.advisorId,
    courseCode: req.query.courseCode,
    submittedOn: req.query.submittedOn,
    page,
    limit,
  });
  res.json({ success: true, data: { items, meta } });
});
