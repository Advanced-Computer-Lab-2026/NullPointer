import { asyncHandler } from '../utils/asyncHandler.js';
import * as advisingScheduleService from '../services/advisingSchedule.service.js';

// GET /api/advising-schedules/students/:studentId (REQ-062): the student, the term being advised,
// their submitted preferences and their schedule for that term (if one exists yet)
export const getSetup = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.getDraftSetup(req.user, req.params.studentId, {
    termId: req.query.termId,
  });
  res.json({ success: true, data });
});

// POST /api/advising-schedules/students/:studentId (REQ-062): create the student's open draft
export const createDraft = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.createDraft(req.user, req.params.studentId, {
    termId: req.body.termId,
  });
  res.status(201).json({ success: true, data });
});