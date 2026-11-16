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

// GET /api/advising-schedules/students/:studentId/draft (REQ-074): the saved draft to keep editing
export const getDraft = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.getDraft(req.user, req.params.studentId, {
    termId: req.query.termId,
  });
  res.json({ success: true, data });
});

// PUT /api/advising-schedules/students/:studentId/draft (REQ-074): save the draft as it is now
export const saveDraft = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.saveDraft(req.user, req.params.studentId, req.body);
  res.json({ success: true, data });
});

// POST /api/advising-schedules/students/:studentId/draft/ready (REQ-080): mark it ready for review
export const markReady = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.markReadyForReview(
    req.user,
    req.params.studentId,
    req.body,
  );
  res.json({ success: true, data });
});

// POST /api/advising-schedules/students/:studentId/draft/process (REQ-081): make the schedule final
export const processSchedule = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.processSchedule(
    req.user,
    req.params.studentId,
    req.body,
  );
  res.json({ success: true, data });
});

// GET /api/advising-schedules/students/:studentId/draft/offerings/:offeringId (REQ-075):
// one course's lecture, tutorial and lab slots with the seats left in each
export const getOfferingSlots = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.getOfferingSlots(
    req.user,
    req.params.studentId,
    req.params.offeringId,
    { termId: req.query.termId },
  );
  res.json({ success: true, data });
});

// GET /api/advising-schedules/students/:studentId/draft/validation (REQ-079): every validation issue, checked now
export const getValidation = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.getValidation(req.user, req.params.studentId, {
    termId: req.query.termId,
  });
  res.json({ success: true, data });
});

// POST /api/advising-schedules/students/:studentId/draft/reopen (REQ-082): back to draft, with a reason
export const reopenSchedule = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.reopenSchedule(
    req.user,
    req.params.studentId,
    req.body,
  );
  res.json({ success: true, data });
});
