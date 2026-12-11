import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/advisorMeetings.service.js';

// Advisor office hours, advisor side: works on req.user only, so an advisor sees and changes only their own meetings.
export const list = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { status, when } = req.query;
  res.json({
    success: true,
    data: await service.listAdvisorMeetings(req.user, { status, when, page, limit }),
  });
});

export const setOutcome = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.setOutcome(req.user, req.params.id, req.body) });
});

export const setNote = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.setNote(req.user, req.params.id, req.body) });
});
