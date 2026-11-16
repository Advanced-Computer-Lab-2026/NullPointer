import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import {
  decideExitExamReview as decideExitExamReviewService,
  listExitExamReviews as listExitExamReviewsService,
} from '../services/exitExamReview.service.js';

// GET /api/exit-exam-reviews?status=&page=&limit=: the requests, pending first (REQ-109).
export const listExitExamReviews = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await listExitExamReviewsService(req.user, {
    status: req.query.status,
    page,
    limit,
  });
  res.json({ success: true, data: { items, meta } });
});

// PATCH /api/exit-exam-reviews/:id { decision, responseNote }: the Coordinator approves or rejects a request (REQ-109).
export const decideExitExamReview = asyncHandler(async (req, res) => {
  const { decision, responseNote } = req.body;
  const request = await decideExitExamReviewService(req.user, req.params.id, {
    decision,
    responseNote,
  });
  res.json({ success: true, data: request });
});
