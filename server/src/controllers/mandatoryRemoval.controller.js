import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as mandatoryRemovalService from '../services/mandatoryRemoval.service.js';
import { listRemovalRequests } from '../services/mandatoryRemovalList.service.js';

// POST /api/mandatory-removals (REQ-064): an advisor asks for a mandatory course to be removed
export const createRequest = asyncHandler(async (req, res) => {
  const data = await mandatoryRemovalService.createRemovalRequest(req.user, req.body);
  res.status(201).json({ success: true, data });
});



// GET /api/mandatory-removals (REQ-065/066/067): the Coordinator's list, with search and filters
export const listRequests = asyncHandler(async (req, res) => {
  const { items, meta } = await listRemovalRequests(req.user, req.query, parsePage(req.query));
  res.json({ success: true, data: { items, meta } }); // docs/SERVER_HELPERS.md, "Pagination"
});
