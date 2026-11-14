import * as service from '../services/graduationReview.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';

export const listReviews = asyncHandler( async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await service.listGraduationReviews(req.user, { 
    page, 
    limit, 
    status: req.query.status 
  });
  res.json({ success: true, data: { items, meta } });
});

export const getReview = asyncHandler(async (req, res) => {
  const plan = await service.getGraduationReview(req.user, req.params.id);
  res.json({ success: true, data: { plan } });
});