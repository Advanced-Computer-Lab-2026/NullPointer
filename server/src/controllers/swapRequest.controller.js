import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as swapRequestService from '../services/swapRequest.service.js';

// GET /api/swap-requests/current?term=: the term's swap deadline and the student's open request, if any (REQ-035).
export const getCurrentSwapRequest = asyncHandler(async (req, res) => {
  const result = await swapRequestService.getCurrentSwapRequest(req.user._id, req.query.term);
  res.json({ success: true, data: result });
});

// POST /api/swap-requests: submits a whole-schedule swap request (REQ-035).
export const createSwapRequest = asyncHandler(async (req, res) => {
  const request = await swapRequestService.createSwapRequest(req.user, req.body);
  res.status(201).json({ success: true, data: request });
});

// GET /api/swap-requests?page=&limit=: my submitted and completed swap requests with their statuses (REQ-038).
export const listMySwapRequests = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await swapRequestService.listMySwapRequests(req.user._id, {
    page,
    limit,
  });
  res.json({ success: true, data: { items, meta } });
});
