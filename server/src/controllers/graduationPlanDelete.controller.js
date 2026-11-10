import { asyncHandler } from '../utils/asyncHandler.js';
import { deleteGraduationPlan } from '../services/graduationPlanDelete.service.js';

// DELETE /api/graduation-plan-deletes/:id: deletes a draft plan that this advisor created (REQ-105).
export const remove = asyncHandler(async (req, res) => {
  await deleteGraduationPlan(req.user, req.params.id);
  res.json({ success: true, data: { deleted: true } });
});
