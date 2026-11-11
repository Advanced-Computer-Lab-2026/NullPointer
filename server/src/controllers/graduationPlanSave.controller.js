import { asyncHandler } from '../utils/asyncHandler.js';
import * as graduationPlanSaveService from '../services/graduationPlanSave.service.js';

// POST /api/graduation-plan-drafts { studentId, terms }: saves a new draft graduation plan from the terms chosen (REQ-103).
export const create = asyncHandler(async (req, res) => {
  const { studentId, terms, coveredByExitExam } = req.body;
  const plan = await graduationPlanSaveService.createGraduationPlan(req.user, studentId, {
    terms,
    coveredByExitExam,
  });
  res.status(201).json({ success: true, data: plan });
});
