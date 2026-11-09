import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/eligibleCourses.controller.js';
import { ROLES, STUDENT_ID_REGEX } from '../config/constants.js';

// Mounted automatically at /api/eligible-courses
const router = Router();

const params = Joi.object({
  studentId: Joi.string()
    .pattern(STUDENT_ID_REGEX)
    .required()
    .messages({ 'string.pattern.base': 'Student ID must look like 64-12345' }),
});
const query = Joi.object({
  termId: Joi.string().hex().length(24).messages({
    'string.hex': 'termId must be a valid id',
    'string.length': 'termId must be a valid id',
  }),
  // validate() strips unknown keys, so paging must be listed here to reach the service
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});

// REQ-070
router.get(
  '/students/:studentId',
  authenticate,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  validate(params, 'params'),
  validate(query, 'query'),
  controller.getEligibleCourses,
);

export default router;
