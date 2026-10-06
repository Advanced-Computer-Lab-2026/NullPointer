import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/advisingSchedule.controller.js';
import { ROLES, STUDENT_ID_REGEX } from '../config/constants.js';

// Mounted automatically at /api/advising-schedules
const router = Router();

const termId = Joi.string().hex().length(24).messages({
  'string.hex': 'termId must be a valid id',
  'string.length': 'termId must be a valid id',
});
const studentParams = Joi.object({
  studentId: Joi.string()
    .pattern(STUDENT_ID_REGEX)
    .required()
    .messages({ 'string.pattern.base': 'Student ID must look like 64-12345' }),
});
const termQuery = Joi.object({ termId });
const createBody = Joi.object({ termId });

// Advisors (for their assigned students) and Coordinators (for anyone) build advising schedules
const builders = authorize(ROLES.ADVISOR, ROLES.COORDINATOR);

// REQ-062: the student, the term being advised, their preferences and their current schedule
router.get(
  '/students/:studentId',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(termQuery, 'query'),
  controller.getSetup,
);
// REQ-062: create an open draft schedule for the advising student
router.post(
  '/students/:studentId',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(createBody),
  controller.createDraft,
);

export default router;
