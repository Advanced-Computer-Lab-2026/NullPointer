import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/dashboard.controller.js';
import { ROLES, STUDENT_ROLES, WORKFLOW_STATUS_VALUES, BLOCKING_STEPS, BLOCKING_STEP_NONE } from '../config/constants.js';
import { REQUEST_TYPE_KEYS, UNASSIGNED_ADVISOR } from '../services/dashboard.service.js';

// Pending-work dashboard (REQ-122). Mounted automatically at /api/dashboard. Owner: Omar Elhousseiny.
const router = Router();

const studentsQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  studentType: Joi.string()
    .valid(...STUDENT_ROLES)
    .messages({ 'any.only': 'Student type must be normal_student or advising_student' }),
  workflowStatus: Joi.string()
    .valid(...WORKFLOW_STATUS_VALUES)
    .messages({ 'any.only': 'Workflow status is not a known status' }),
  blockingStep: Joi.string()
    .valid(...BLOCKING_STEPS, BLOCKING_STEP_NONE) // 'none' = not blocked
    .messages({ 'any.only': 'Blocking step is not a known step' }),
  requestType: Joi.string()
    .valid(...REQUEST_TYPE_KEYS)
    .messages({ 'any.only': 'Request type is not a known request type' }),
  // Optional shortcuts used by the page's stat tiles and search box (additive; every older call works unchanged)
  blocked: Joi.boolean().messages({ 'boolean.base': 'Blocked must be true or false' }),
  awaiting: Joi.boolean().messages({ 'boolean.base': 'Awaiting must be true or false' }),
  q: Joi.string().trim().allow('').max(100).messages({ 'string.max': 'Search must be at most 100 characters' }),
  advisor: Joi.alternatives()
    .try(Joi.string().hex().length(24), Joi.string().valid(UNASSIGNED_ADVISOR))
    .messages({ 'alternatives.match': 'Advisor must be a valid id or none' }),
}).prefs({ stripUnknown: false });

// REQ-122: the Coordinator's dashboard (workbook: Coordinator only)
router.use(authenticate, authorize(ROLES.COORDINATOR));

router.get('/pending-work', validate(Joi.object({}).prefs({ stripUnknown: false }), 'query'), controller.pendingWork);
router.get('/pending-work/students', validate(studentsQuery, 'query'), controller.pendingWorkStudents);

export default router;
