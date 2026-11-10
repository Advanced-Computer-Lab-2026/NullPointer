import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as slotChangeRequestService from '../services/slotChangeRequest.service.js';

// GET /api/slot-change-requests/options: the schedule's slots and whether a request can be made now (REQ-040).
export const getSlotChangeOptions = asyncHandler(async (req, res) => {
  const result = await slotChangeRequestService.getSlotChangeOptions(req.user._id);
  res.json({ success: true, data: result });
});

// GET /api/slot-change-requests?page=&limit=: my requests, statuses and responses (REQ-041).
export const listMySlotChangeRequests = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await slotChangeRequestService.listMySlotChangeRequests(req.user, {
    page,
    limit,
  });
  res.json({ success: true, data: { items, meta } });
});

// POST /api/slot-change-requests: requests a change to one slot of my schedule (REQ-040).
export const createSlotChangeRequest = asyncHandler(async (req, res) => {
  const request = await slotChangeRequestService.createSlotChangeRequest(req.user, req.body);
  res.status(201).json({ success: true, data: request });
});

// POST /api/slot-change-requests/:id/withdraw: withdraws my pending request (REQ-042).
export const withdrawSlotChangeRequest = asyncHandler(async (req, res) => {
  const result = await slotChangeRequestService.withdrawSlotChangeRequest(req.user, req.params.id);
  res.json({ success: true, data: result });
});
