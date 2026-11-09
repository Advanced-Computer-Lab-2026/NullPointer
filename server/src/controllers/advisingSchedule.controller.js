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
// REQ-085: ?studentId= narrows the list to the students whose ID matches
// REQ-086: ?advisorId=, ?decision=, ?settlementOption=, ?settlementStatus= filter it
export const listExtraCreditRequests = asyncHandler(async (req, res) => {
  const { termId, decision, studentId, advisorId, settlementOption, settlementStatus } = req.query;
  const data = await advisingScheduleService.listExtraCreditRequests(req.user, {
    termId,
    decision,
    studentId,
    advisorId,
    settlementOption,
    settlementStatus,
  });
  res.json({ success: true, data });
});

// POST /api/advising-schedules/extra-credit-requests/:requestId/decision (REQ-087): approve or reject
// one extra-hours request with a response note (Coordinator)
export const decideExtraCreditRequest = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.decideExtraCreditRequest(req.user, req.params.requestId, {
    decision: req.body.decision,
    note: req.body.note,
  });
  res.json({ success: true, data });
});

// GET /api/advising-schedules/extra-credit-requests/:requestId (REQ-095): one request with its status and
// decision history (Coordinator: any; Advisor: their students'; advising student: their own)
export const getExtraCreditRequest = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.getExtraCreditRequest(req.user, req.params.requestId);
  res.json({ success: true, data });
});

// POST /api/advising-schedules/extra-credit-requests/:requestId/withdraw (REQ-096): the Advisor withdraws
// a pending extra-hours request
export const withdrawExtraCreditRequest = asyncHandler(async (req, res) => {
  const data = await advisingScheduleService.withdrawExtraCreditRequest(req.user, req.params.requestId);
  res.json({ success: true, data });
});
