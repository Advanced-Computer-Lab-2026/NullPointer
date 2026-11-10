import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/extraHours.service.js';

// GET /api/extra-hours/students/:studentId/options (REQ-083): what the request form needs
export const getOptions = asyncHandler(async (req, res) => {
  const data = await service.getRequestOptions(req.user, req.params.studentId, { termId: req.query.termId });
  res.json({ success: true, data });
});

// POST /api/extra-hours/students/:studentId (REQ-083): the Advisor requests extra hours
export const create = asyncHandler(async (req, res) => {
  const data = await service.requestExtraHours(req.user, req.params.studentId, req.body);
  res.status(201).json({ success: true, data });
});

// GET /api/extra-hours (REQ-084/085/086/095): one page of requests, scoped by role
export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listRequests(req.user, req.query, parsePage(req.query));
  res.json({ success: true, data: { items, meta } }); // docs/SERVER_HELPERS.md, "Pagination"
});

// GET /api/extra-hours/:id (REQ-095): one request with its status and decision history
export const getOne = asyncHandler(async (req, res) => {
  const data = await service.getRequest(req.user, req.params.id);
  res.json({ success: true, data });
});

// POST /api/extra-hours/:id/decision (REQ-087): the Coordinator approves or rejects with a response note
export const decide = asyncHandler(async (req, res) => {
  const data = await service.decideRequest(req.user, req.params.id, req.body);
  res.json({ success: true, data });
});

// POST /api/extra-hours/:id/withdraw (REQ-096): the Advisor withdraws a pending request
export const withdraw = asyncHandler(async (req, res) => {
  const data = await service.withdrawRequest(req.user, req.params.id);
  res.json({ success: true, data });
});
