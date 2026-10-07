import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { MAJORS, ROLES } from '../config/constants.js';
import * as scheduleAssignmentController from '../controllers/scheduleAssignment.controller.js';

// Mounted automatically at /api/schedule-assignments. REQ-030, Coordinator only.
const router = Router();

// A required 24-hex id with readable messages, e.g. objectId('Term').
// One pattern rule, so a bad id gives a single message.
const objectId = (label) =>
  Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({
      'string.empty': `${label} is required`,
      'any.required': `${label} is required`,
      'string.pattern.base': `${label} is not a valid id`,
      'string.base': `${label} is not a valid id`,
    });

const cohortFields = {
  term: objectId('Term'),
  major: Joi.string()
    .valid(...MAJORS)
    .required()
    .messages({
      'any.only': `Major must be one of ${MAJORS.join(', ')}`,
      'string.empty': 'Major is required',
      'any.required': 'Major is required',
      'string.base': `Major must be one of ${MAJORS.join(', ')}`,
    }),
  semester: Joi.number().integer().min(1).max(12).required().messages({
    'number.base': 'Semester must be a whole number from 1 to 12',
    'number.integer': 'Semester must be a whole number from 1 to 12',
    'number.min': 'Semester must be a whole number from 1 to 12',
    'number.max': 'Semester must be a whole number from 1 to 12',
    'any.required': 'Semester is required',
  }),
};

const cohortSchema = Joi.object(cohortFields);
const studentParamsSchema = Joi.object({ studentId: objectId('Student') });
const assignBodySchema = Joi.object({
  term: objectId('Term'),
  groupNumber: Joi.number().integer().min(1).required().messages({
    'number.base': 'Group number must be a whole number of at least 1',
    'number.integer': 'Group number must be a whole number of at least 1',
    'number.min': 'Group number must be a whole number of at least 1',
    'any.required': 'Group number is required',
  }),
});

const coordinatorOnly = [authenticate, authorize(ROLES.COORDINATOR)];

router.get('/terms', coordinatorOnly, scheduleAssignmentController.listTerms); // REQ-030
router.get(
  '/cohort',
  coordinatorOnly,
  validate(cohortSchema, 'query'),
  scheduleAssignmentController.getCohort,
); // REQ-030
router.post(
  '/auto',
  coordinatorOnly,
  validate(cohortSchema),
  scheduleAssignmentController.autoAssign,
); // REQ-030
router.put(
  '/students/:studentId',
  coordinatorOnly,
  validate(studentParamsSchema, 'params'),
  validate(assignBodySchema),
  scheduleAssignmentController.assignStudent,
); // REQ-030

export default router;
