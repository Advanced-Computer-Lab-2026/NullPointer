import { Router } from 'express';
import Joi from 'joi';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { REJECTED_DECISION } from '../services/graduationPlanDecision.service.js';
import { decide } from '../controllers/graduationPlanDecision.controller.js';

// Mounted automatically at /api/graduation-plan-decisions (REQ-113: the Coordinator accepts or rejects a submitted
// plan). Owner: Zeiad. Any Coordinator can decide any submitted plan. Listing and opening the submitted plans is
// REQ-110 to 112, not here.
const router = Router();

const planIdParams = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': 'Graduation plan is not a valid id' }),
});

// Accept or reject, always with a response note. "rejected" is a decision only: the stored status goes back to draft.
const decisionBody = Joi.object({
  decision: Joi.string()
    .valid(GRADUATION_PLAN_STATUS.ACCEPTED, REJECTED_DECISION)
    .required()
    .messages({
      'any.only': 'Decision must be accepted or rejected',
      'any.required': 'Choose accept or reject',
      'string.base': 'Decision must be accepted or rejected',
    }),
  responseNote: Joi.string().trim().required().messages({
    'any.required': 'Write a response note',
    'string.base': 'The response note must be text',
    'string.empty': 'Write a response note',
  }),
});

router.patch(
  '/:id',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(planIdParams, 'params'),
  validate(decisionBody),
  decide,
); // REQ-113

export default router;
