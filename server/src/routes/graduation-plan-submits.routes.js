import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { createGraduationPlanSchema } from './graduation-plan-drafts.routes.js';
import { submit } from '../controllers/graduationPlanSubmit.controller.js';

// Mounted automatically at /api/graduation-plan-submits (REQ-107: submit a finalized plan). Owner: Zeiad.
// The body is the one of creating a plan: the student, the terms and the exit exam tick. Terms may be empty here, but
// the completeness check refuses an empty plan.
const router = Router();

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(createGraduationPlanSchema),
  submit,
); // REQ-107

export default router;
