import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/advisingCourses.controller.js';
import { ROLES, STUDENT_ID_REGEX } from '../config/constants.js';

// Mounted automatically at /api/advising-courses
const router = Router();

const termId = Joi.string()
  .hex()
  .length(24)
  .messages({ 'string.hex': 'termId must be a valid id', 'string.length': 'termId must be a valid id' });
const studentParams = Joi.object({
  studentId: Joi.string()
    .pattern(STUDENT_ID_REGEX)
    .required()
    .messages({ 'string.pattern.base': 'Student ID must look like 64-12345' }),
});
const termQuery = Joi.object({ termId });
const mandatoryBody = Joi.object({
  termId,
  courseCodes: Joi.array().items(Joi.string().trim().min(1).max(20)).max(30).required(),
});

// Advisors (for their assigned students) and Coordinators (for anyone) build advising schedules
const builders = authorize(ROLES.ADVISOR, ROLES.COORDINATOR);

// REQ-063 and REQ-073: mandatory candidates (with the chosen ones and removal requests) and the credit-hour allowance
router.get(
  '/students/:studentId',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(termQuery, 'query'),
  controller.getCourses,
);
// REQ-063: choose the mandatory courses to include in the student's draft schedule
router.put(
  '/students/:studentId/mandatory',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(mandatoryBody),
  controller.saveMandatory,
);

export default router;
