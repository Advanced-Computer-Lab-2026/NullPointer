import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/mandatoryRemoval.controller.js';
import {
  MANDATORY_REMOVAL_REASON_VALUES,
  ROLES,
  STUDENT_ID_REGEX,
} from '../config/constants.js';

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

export default router;
