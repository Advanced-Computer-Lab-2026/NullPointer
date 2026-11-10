import { asyncHandler } from '../utils/asyncHandler.js';
import * as graduationPlanService from '../services/graduationPlan.service.js';

// POST /api/graduation-plans { studentId, terms }: creates a draft graduation plan from the terms the advisor chose (REQ-103).
export const create = asyncHandler(async (req, res) => {
  const { studentId, terms } = req.body;
  const plan = await graduationPlanService.createGraduationPlan(req.user, studentId, { terms });
  res.status(201).json({ success: true, data: plan });
});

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

// PATCH /api/graduation-plans/:id { terms }: replaces the terms of a draft plan (REQ-104).
export const update = asyncHandler(async (req, res) => {
  const plan = await graduationPlanService.updateGraduationPlan(req.user, req.params.id, {
    terms: req.body.terms,
  });
  res.json({ success: true, data: plan });
});
