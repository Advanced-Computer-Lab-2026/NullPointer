import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/myAdvisorMeetings.service.js';

// Advisor office hours, student side: works on req.user only, so a student sees and changes only their own meetings.
export const slots = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getMySlots(req.user) });
});

export const list = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  res.json({ success: true, data: await service.listMyMeetings(req.user, { page, limit }) });
});

export const book = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await service.bookMeeting(req.user, req.body) });
});

export const cancel = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.cancelMeeting(req.user, req.params.id, req.body) });
});

export const reschedule = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await service.rescheduleMeeting(req.user, req.params.id, req.body),
  });
});
