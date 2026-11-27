import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/settlementReversal.service.js';

// REQ-102: the Coordinator or Administrator decides the students' requests to cancel paid or deferred extra hours.
// Owner: Omar Ahmed.

// GET /api/extra-hours-reversals: one page of cancellation requests, newest first
export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listCancellationRequests(req.query, parsePage(req.query));
  res.json({ success: true, data: { items, meta } });
});

// GET /api/extra-hours-reversals/:id: one cancellation request with the payment and the schedule effect
export const getOne = asyncHandler(async (req, res) => {
  const data = await service.getCancellationRequest(req.params.id);
  res.json({ success: true, data });
});

// POST /api/extra-hours-reversals/:id/approve: refunds the payment or cancels the deferred charge
export const approve = asyncHandler(async (req, res) => {
  const data = await service.approveCancellation(req.user, req.params.id, req.body);
  res.json({ success: true, data });
});

// POST /api/extra-hours-reversals/:id/reject: rejects with a note; nothing else changes
export const reject = asyncHandler(async (req, res) => {
  const data = await service.rejectCancellation(req.user, req.params.id, req.body);
  res.json({ success: true, data });
});
