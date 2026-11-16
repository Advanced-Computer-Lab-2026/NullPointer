import { Router } from 'express';
import Joi from 'joi';
import { EXIT_EXAM_STATUS, EXIT_EXAM_STATUS_VALUES, ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  decideExitExamReview,
  listExitExamReviews,
} from '../controllers/exitExamReview.controller.js';

// Mounted automatically at /api/exit-exam-reviews (REQ-109: the Coordinator decides the exit exam requests). Owner: Zeiad.
// The advisors send the requests in exit-exam-requests.routes.js (REQ-108). Any Coordinator can decide any request.
const router = Router();

const listQuery = Joi.object({
  status: Joi.string()
    .valid(...EXIT_EXAM_STATUS_VALUES)
    .messages({ 'any.only': `Status must be one of ${EXIT_EXAM_STATUS_VALUES.join(', ')}` }),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});

const requestIdParams = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': 'Exit exam request is not a valid id' }),
});

// Approve or reject, always with a response note.
const decisionBody = Joi.object({
  decision: Joi.string()
    .valid(EXIT_EXAM_STATUS.APPROVED, EXIT_EXAM_STATUS.REJECTED)
    .required()
    .messages({
      'any.only': 'Decision must be approved or rejected',
      'any.required': 'Choose approve or reject',
      'string.base': 'Decision must be approved or rejected',
    }),
  responseNote: Joi.string().trim().required().messages({
    'any.required': 'Write a response note',
    'string.base': 'The response note must be text',
    'string.empty': 'Write a response note',
  }),
});

router.get(
  '/',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(listQuery, 'query'),
  listExitExamReviews,
); // REQ-109

router.patch(
  '/:id',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(requestIdParams, 'params'),
  validate(decisionBody),
  decideExitExamReview,
); // REQ-109

export default router;
