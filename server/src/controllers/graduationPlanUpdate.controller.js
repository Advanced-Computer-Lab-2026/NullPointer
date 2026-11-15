import { asyncHandler } from '../utils/asyncHandler.js';
import * as graduationPlanUpdateService from '../services/graduationPlanUpdate.service.js';

// PATCH /api/graduation-plan-updates/:id { terms }: replaces the terms of a draft plan when something is new (REQ-104).
// `meta.changed` is false when the advisor sent the same courses in the same terms: nothing was saved.
export const update = asyncHandler(async (req, res) => {
  const { plan, changed } = await graduationPlanUpdateService.updateGraduationPlan(
    req.user,
    req.params.id,
    { terms: req.body.terms, coveredByExitExam: req.body.coveredByExitExam },
  );
  res.json({ success: true, data: plan, meta: { changed } });
});
