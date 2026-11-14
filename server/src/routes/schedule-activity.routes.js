import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/scheduleActivity.controller.js';
import { ROLES, STUDENT_ID_REGEX, SCHEDULE_ACTIVITY_ACTION_VALUES } from '../config/constants.js';

// Schedule activity history (REQ-123/124). Mounted automatically at /api/schedule-activity. Owner: Omar Elhousseiny.
const router = Router();

const END_BEFORE_START = 'End date must be on or after the start date';

// Unknown query keys are rejected (400), not stripped.
const listQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  student: Joi.alternatives()
    .try(Joi.string().hex().length(24), Joi.string().pattern(STUDENT_ID_REGEX))
    .messages({ 'alternatives.match': 'Student must be a student ID like 64-12345 or a valid id' }),
  action: Joi.string()
    .valid(...SCHEDULE_ACTIVITY_ACTION_VALUES)
    .messages({ 'any.only': 'Action must be processed or reopened' }),
  from: Joi.date().iso().messages({ 'date.format': 'Start date must be a valid date', 'date.base': 'Start date must be a valid date' }),
  to: Joi.date()
    .iso()
    .when('from', { is: Joi.exist(), then: Joi.date().min(Joi.ref('from')).messages({ 'date.min': END_BEFORE_START }) })
    .messages({ 'date.format': 'End date must be a valid date', 'date.base': 'End date must be a valid date', 'date.min': END_BEFORE_START }),
}).prefs({ stripUnknown: false });

router.use(authenticate);

// REQ-123/124: Coordinators and Administrators see the whole history
router.get('/', authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), validate(listQuery, 'query'), controller.list);

export default router;
