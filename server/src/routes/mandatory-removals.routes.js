import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/mandatoryRemoval.controller.js';
import {
  MANDATORY_REMOVAL_REASON_VALUES,
  MANDATORY_REMOVAL_STATUS_VALUES,
  ROLES,
  STUDENT_ID_REGEX,
} from '../config/constants.js';
import { isCalendarDate } from '../utils/localDay.js';
import * as reviewController from '../controllers/mandatoryRemovalReview.controller.js';
import { MANDATORY_REMOVAL_STATUS } from '../config/constants.js';

// Mounted automatically at /api/mandatory-removals
const router = Router();

const createBody = Joi.object({
  studentId: Joi.string()
    .pattern(STUDENT_ID_REGEX)
    .required()
    .messages({
      'string.pattern.base': 'Student ID must look like 64-12345',
      'any.required': 'Student ID is required',
    }),
  termId: Joi.string()
    .hex()
    .length(24)
    .messages({ 'string.hex': 'termId must be a valid id', 'string.length': 'termId must be a valid id' }),
  courseCode: Joi.string()
    .trim()
    .min(1)
    .max(20)
    .required()
    .messages({ 'string.empty': 'Choose the course', 'any.required': 'Choose the course' }),
  reason: Joi.string()
    .valid(...MANDATORY_REMOVAL_REASON_VALUES)
    .required()
    .messages({ 'any.only': 'Choose one of the listed reasons', 'any.required': 'Choose a reason' }),
  note: Joi.string()
    .trim()
    .min(3)
    .max(500)
    .required()
    .messages({
      'string.empty': 'Add a short note for the Coordinator',
      'string.min': 'Add a short note for the Coordinator',
      'string.max': 'The note can have at most 500 characters',
      'any.required': 'Add a short note for the Coordinator',
    }),
});

// REQ-064: an Advisor (for an assigned student) asks to remove a mandatory course
router.post('/', authenticate, authorize(ROLES.ADVISOR), validate(createBody), controller.createRequest);

// REQ-065/066/067: page, search and filters (all optional, they combine)
const removalListId = (name) =>
  Joi.string()
    .hex()
    .length(24)
    .messages({ 'string.hex': `${name} must be a valid id`, 'string.length': `${name} must be a valid id` });
const removalListDay = (name) =>
  Joi.string().custom((value, helpers) =>
    isCalendarDate(value) ? value : helpers.message(`${name} must be a date like 2026-11-03`),
  );
const removalListQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  q: Joi.string().trim().max(100).allow(''),
  advisorId: removalListId('advisorId'),
  status: Joi.string().valid(...MANDATORY_REMOVAL_STATUS_VALUES),
  dateFrom: removalListDay('The start date'),
  dateTo: removalListDay('The end date').custom((value, helpers) => {
    const from = helpers.state.ancestors[0].dateFrom;
    return from && value < from ? helpers.message('The end date must not be before the start date') : value;
  }),
});

// REQ-065/066/067: the Coordinator sees every request, newest first, and can search and filter them
router.get('/', authenticate, authorize(ROLES.COORDINATOR), validate(removalListQuery, 'query'), controller.listRequests);

// REQ-068/069: one request, and the Coordinator's decision on it
const removalIdParams = Joi.object({
  id: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({ 'string.hex': 'The request id is not valid', 'string.length': 'The request id is not valid' }),
});
const removalDecisionBody = Joi.object({
  decision: Joi.string()
    .valid(MANDATORY_REMOVAL_STATUS.APPROVED, MANDATORY_REMOVAL_STATUS.REJECTED)
    .required()
    .messages({ 'any.only': 'Choose approve or reject', 'any.required': 'Choose approve or reject' }),
  note: Joi.string()
    .trim()
    .min(1)
    .max(500)
    .required()
    .messages({
      'string.empty': 'Write a response note for the advisor',
      'any.required': 'Write a response note for the advisor',
      'string.max': 'The response note can have at most 500 characters',
    }),
});

// REQ-068: the details of one request
router.get('/:id', authenticate, authorize(ROLES.COORDINATOR), validate(removalIdParams, 'params'), reviewController.getRequest);
// REQ-069: approve or reject it, always with a response note
router.post(
  '/:id/decision',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(removalIdParams, 'params'),
  validate(removalDecisionBody),
  reviewController.decideRequest,
);

export default router;
