import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/scheduleActivity.controller.js';
import { ROLES, STUDENT_ID_REGEX, SCHEDULE_ACTIVITY_ACTION_VALUES } from '../config/constants.js';

// Schedule activity history (REQ-123 to REQ-126). Mounted automatically at /api/schedule-activity. Owner: Omar Elhousseiny.
const router = Router();

const END_BEFORE_START = 'End date must be on or after the start date';

// Filters shared by the list and the export. Unknown query keys are rejected (400), not stripped.
const filterKeys = {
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
  // REQ-125: student ID, staff name or staff email; blank is ignored
  q: Joi.string().trim().allow('').max(100).messages({ 'string.max': 'Search must be at most 100 characters' }),
};

const listQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  ...filterKeys,
}).prefs({ stripUnknown: false });

// The export has no paging: page and limit are unknown keys here (400).
const exportQuery = Joi.object(filterKeys).prefs({ stripUnknown: false });

router.use(authenticate);

const STAFF_READERS = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

// REQ-123/124/125: Coordinators and Administrators see the whole history
router.get('/', authorize(...STAFF_READERS), validate(listQuery, 'query'), controller.list);
// REQ-126: the same filters as a CSV download
router.get('/export', authorize(...STAFF_READERS), validate(exportQuery, 'query'), controller.exportCsv);

export default router;
