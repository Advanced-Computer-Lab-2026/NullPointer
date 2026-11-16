import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/settlementReversal.service.js';

// REQ-102: the Coordinator or Administrator refunds a paid extra-hours charge or cancels a deferred one.
// Owner: Omar Ahmed.

// GET /api/extra-hours-reversals: one page of paid, deferred, refunded and cancelled requests
export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listReversibleRequests(req.query, parsePage(req.query));
  res.json({ success: true, data: { items, meta } });
});

// GET /api/extra-hours-reversals/:id: one request, its record and what a reversal does to the schedule
export const getOne = asyncHandler(async (req, res) => {
  const data = await service.getReversibleRequest(req.params.id);
  res.json({ success: true, data });
});

// POST /api/extra-hours-reversals/:id/reverse: refund to the wallet, or cancel the deferred charge
export const reverse = asyncHandler(async (req, res) => {
  const data = await service.reverseSettlement(req.user, req.params.id, req.body);
  res.json({ success: true, data });
});
