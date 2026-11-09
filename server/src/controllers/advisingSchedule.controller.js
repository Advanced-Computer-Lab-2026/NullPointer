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

// POST /api/advising-schedules/students/:studentId/extra-credit (REQ-083): request extra credit hours
export const requestExtraCredit = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.requestExtraCredit(
    req.user,
    req.params.studentId,
    req.body,
  );
  res.status(201).json({ success: true, data });
});

// GET /api/advising-schedules/extra-credit-requests (REQ-084): all extra-hours requests (Coordinator)
export const listExtraCreditRequests = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.listExtraCreditRequests(req.user, {
    termId: req.query.termId,
    decision: req.query.decision,
  });
  res.json({ success: true, data });
});