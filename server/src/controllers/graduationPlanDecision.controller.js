import { asyncHandler } from '../utils/asyncHandler.js';
import { decideGraduationPlan } from '../services/graduationPlanDecision.service.js';

// PATCH /api/graduation-plan-decisions/:id { decision, responseNote }: the Coordinator accepts or rejects a submitted
// graduation plan (REQ-113).
export const decide = asyncHandler(async (req, res) => {
  const { decision, responseNote } = req.body;
  const plan = await decideGraduationPlan(req.user, req.params.id, { decision, responseNote });
  res.json({ success: true, data: plan });
});
