import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/extraHours.controller.js';
import {
  ROLES,
  STUDENT_ID_REGEX,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_DECISION_VALUES,
  SETTLEMENT_STATUS_VALUES,
  SETTLEMENT_OPTION_VALUES,
} from '../config/constants.js';
import { SETTLEMENT_NOT_STARTED } from '../services/extraHours.service.js';

// Extra-hours requests (REQ-083 to 087, 095, 096, 120). Mounted automatically at /api/extra-hours. Owner: Eslam.
const router = Router();

const objectId = (name) =>
  Joi.string()
    .hex()
    .length(24)
    .messages({ 'string.hex': `${name} must be a valid id`, 'string.length': `${name} must be a valid id` });

const idParams = Joi.object({ id: objectId('id').required() });
const studentParams = Joi.object({
  studentId: Joi.string()
    .pattern(STUDENT_ID_REGEX)
    .required()
    .messages({ 'string.pattern.base': 'Student ID must look like 64-12345' }),
});
const termQuery = Joi.object({ termId: objectId('termId') });

// REQ-083: the Advisor picks the courses; hours, repeat flag and price are worked out by the server
const createBody = Joi.object({
  termId: objectId('termId'),
  courseIds: Joi.array()
    .items(objectId('courseId'))
    .min(1)
    .max(10)
    .unique()
    .required()
    .messages({
      'array.min': 'Pick at least one course',
      'array.unique': 'Each course can be picked once',
      'any.required': 'Pick at least one course',
    }),
});

// REQ-084/085/086: page, search and filters (all optional, they combine)
const listQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  termId: objectId('termId'),
  studentId: Joi.string()
    .trim()
    .max(10)
    .pattern(/^[\d-]+$/)
    .allow('')
    .messages({
      'string.pattern.base': 'Student ID can only contain digits and a dash, like 64-12345',
      'string.max': 'Student ID is at most 10 characters, like 64-12345',
    }),
  advisorId: objectId('advisorId'),
  status: Joi.string().valid(...EXTRA_HOURS_DECISION_VALUES),
  settlementOption: Joi.string().valid(...SETTLEMENT_OPTION_VALUES),
  settlementStatus: Joi.string().valid(...SETTLEMENT_STATUS_VALUES, SETTLEMENT_NOT_STARTED),
});

// REQ-087: approve or reject, always with a response note
const decisionBody = Joi.object({
  decision: Joi.string()
    .valid(EXTRA_HOURS_DECISION.APPROVED, EXTRA_HOURS_DECISION.REJECTED)
    .required()
    .messages({ 'any.only': 'Decision must be approved or rejected', 'any.required': 'Choose approve or reject' }),
  note: Joi.string().trim().min(1).max(500).required().messages({
    'string.empty': 'Write a response note for the student',
    'any.required': 'Write a response note for the student',
    'string.max': 'The response note is at most 500 characters',
  }),
});

const advisorOnly = authorize(ROLES.ADVISOR);
const viewers = authorize(ROLES.COORDINATOR, ROLES.ADVISOR, ROLES.ADVISING_STUDENT);

router.use(authenticate);

// REQ-083: what the request form needs, then the request (the student's assigned Advisor only)
router.get(
  '/students/:studentId/options',
  advisorOnly,
  validate(studentParams, 'params'),
  validate(termQuery, 'query'),
  controller.getOptions,
);
router.post(
  '/students/:studentId',
  advisorOnly,
  validate(studentParams, 'params'),
  validate(createBody),
  controller.create,
);

// REQ-084/085/086/095: Coordinators see all, Advisors their students', advising students their own
router.get('/', viewers, validate(listQuery, 'query'), controller.list);
router.get('/:id', viewers, validate(idParams, 'params'), controller.getOne);

// REQ-087: the Coordinator's decision
router.post(
  '/:id/decision',
  authorize(ROLES.COORDINATOR),
  validate(idParams, 'params'),
  validate(decisionBody),
  controller.decide,
);

// REQ-096: the Advisor withdraws a pending request (no body)
router.post('/:id/withdraw', advisorOnly, validate(idParams, 'params'), validate(Joi.object({})), controller.withdraw);

export default router;
