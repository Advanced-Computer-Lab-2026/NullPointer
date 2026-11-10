import { Router } from 'express';
import Joi from 'joi';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/graduationPlan.controller.js';

// Mounted automatically at /api/graduation-plans (REQ-103 to 107, 113). Owner: Zeiad. Saving a draft (create and update) is in graduation-plan-drafts.routes.js.
const router = Router();

// A Student _id or a student ID such as 64-10001.
const studentParams = Joi.object({
  studentId: Joi.string()
    .trim()
    .pattern(/^([a-f\d]{24}|\d{2}-\d{4,5})$/i)
    .required()
    .messages({ '*': 'Student must be a student ID such as 64-10001' }),
});

router.get(
  '/terms/:studentId',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(studentParams, 'params'),
  controller.getTerms,
); // REQ-103 and REQ-104: the remaining terms the page offers, with their limits

router.get(
  '/exit-exam/:studentId',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(studentParams, 'params'),
  controller.getExitExam,
); // REQ-103: the approved exit exam shown while choosing the terms

router.get(
  '/draft/:studentId',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(studentParams, 'params'),
  controller.getDraft,
); // REQ-103 and REQ-104: the draft saved earlier, opened for editing

export default router;
