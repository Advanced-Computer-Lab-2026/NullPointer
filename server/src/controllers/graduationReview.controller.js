import * as service from '../services/graduationReview.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';

export const listReviews = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { status, advisor, q, submittedFrom, submittedTo } = req.query;
  const { items, meta } = await service.listGraduationReviews(req.user, {
    page,
    limit,
    status,
    advisor,
    q,
    submittedFrom,
    submittedTo,
  });
  res.json({ success: true, data: { items, meta } });
});

export const listAdvisors = asyncHandler(async (req, res) => {
  const items = await service.listReviewAdvisors();
  res.json({ success: true, data: { items } });
});

export const getReview = asyncHandler(async (req, res) => {
  const plan = await service.getGraduationReview(req.user, req.params.id);
  res.json({ success: true, data: { plan } });
});