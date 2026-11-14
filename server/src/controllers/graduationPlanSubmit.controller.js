import { asyncHandler } from '../utils/asyncHandler.js';
import { submitGraduationPlan } from '../services/graduationPlanSubmit.service.js';

// POST /api/graduation-plan-submits { studentId, terms, coveredByExitExam }: submits the plan on the advisor's screen,
// turning the advisor's draft for the student into a submitted plan, or creating the submitted plan (REQ-107).
export const submit = asyncHandler(async (req, res) => {
  const { studentId, terms, coveredByExitExam } = req.body;
  const plan = await submitGraduationPlan(req.user, studentId, { terms, coveredByExitExam });
  res.json({ success: true, data: plan });
});
