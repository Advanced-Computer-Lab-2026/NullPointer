import { asyncHandler } from '../utils/asyncHandler.js';
import * as graduationPlanService from '../services/graduationPlan.service.js';

// GET /api/graduation-plans/exit-exam/:studentId: the student's approved exit exam, or null (shown on the create page).
export const getExitExam = asyncHandler(async (req, res) => {
  const data = await graduationPlanService.getApprovedExitExam(req.user, req.params.studentId);
  res.json({ success: true, data });
});

// GET /api/graduation-plans/draft/:studentId: the draft plan this advisor saved for the student, or null (REQ-103, 104).
export const getDraft = asyncHandler(async (req, res) => {
  const data = await graduationPlanService.getDraftPlan(req.user, req.params.studentId);
  res.json({ success: true, data });
});

// GET /api/graduation-plans/terms/:studentId: the student's remaining terms, each with its credit-hour limit.
export const getTerms = asyncHandler(async (req, res) => {
  const data = await graduationPlanService.getPlanTerms(req.user, req.params.studentId);
  res.json({ success: true, data });
});
