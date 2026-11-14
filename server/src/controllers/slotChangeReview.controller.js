import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import {
  decideSlotChangeRequest as decideSlotChangeRequestService,
  getSlotChangeReview as getSlotChangeReviewService,
  listSlotChangeReviews as listSlotChangeReviewsService,
} from '../services/slotChangeReview.service.js';
import { listSlotChangeReviewCourses as listSlotChangeReviewCoursesService } from '../services/slotChangeReview.service.js';

// GET /api/slot-change-reviews/filter-options: course codes available to the authorized staff viewer.
export const listSlotChangeReviewCourses = asyncHandler(async (req, res) => {
  const courses = await listSlotChangeReviewCoursesService(req.user);
  res.json({ success: true, data: { courses } });
});

// GET /api/slot-change-reviews?q=&status=&advisorId=&courseCode=&submittedFrom=&submittedTo=&page=&limit=: staff list filters.
export const listSlotChangeReviews = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await listSlotChangeReviewsService(req.user, {
    q: req.query.q,
    status: req.query.status,
    advisorId: req.query.advisorId,
    courseCode: req.query.courseCode,
    submittedFrom: req.query.submittedFrom,
    submittedTo: req.query.submittedTo,
    page,
    limit,
  });
  res.json({ success: true, data: { items, meta } });
});

// GET /api/slot-change-reviews/:id: one request visible to the current staff member (REQ-046).
export const getSlotChangeReview = asyncHandler(async (req, res) => {
  const data = await getSlotChangeReviewService(req.user, req.params.id);
  res.json({ success: true, data });
});

// POST /api/slot-change-reviews/:id/decision: decide one staff-visible pending request (REQ-048).
export const decideSlotChangeRequest = asyncHandler(async (req, res) => {
  const data = await decideSlotChangeRequestService(req.user, req.params.id, req.body);
  res.json({ success: true, data });
});
