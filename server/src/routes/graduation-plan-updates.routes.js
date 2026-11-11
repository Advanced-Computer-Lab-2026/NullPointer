import { Router } from 'express';
import Joi from 'joi';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { MAX_PLAN_TERMS, termSchema, termsMessages } from './graduation-plan-drafts.routes.js';
import * as controller from '../controllers/graduationPlanUpdate.controller.js';

// Mounted automatically at /api/graduation-plan-updates (REQ-104: update a draft plan). Owner: Zeiad.
const router = Router();

// REQ-104: the new terms of the draft. The list may be empty: an unfinished draft is allowed.
const updateGraduationPlanSchema = Joi.object({
  terms: Joi.array()
    .items(termSchema)
    .max(MAX_PLAN_TERMS)
    .required()
    .messages({ ...termsMessages, 'any.required': 'Send the terms of the plan' }),
  // true when the advisor marked the failed course of the approved exit exam as covered
  coveredByExitExam: Joi.boolean().messages({
    'boolean.base': 'Covered by exit exam must be true or false',
  }),
});

const planIdParams = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': 'Graduation plan is not a valid id' }),
});

router.patch(
  '/:id',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(planIdParams, 'params'),
  validate(updateGraduationPlanSchema),
  controller.update,
); // REQ-104

export default router;
