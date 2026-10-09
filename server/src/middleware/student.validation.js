import Joi from 'joi';
import {
  STUDENT_ROLES,
  MAJORS,
  ACADEMIC_STANDINGS,
  WORKFLOW_STATUS_VALUES,
  ACCOUNT_STATUS_VALUES,
  BLOCKING_STEPS,
  BLOCKING_STEP_NONE,
} from '../config/constants.js';

// REQ-006: pagination; REQ-007: search `q`; REQ-008: filters. Unknown query params are stripped by `validate`.
export const listStudentsQuery = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  q: Joi.string().trim().max(100).allow(''),
  studentType: Joi.string().valid(...STUDENT_ROLES),
  advisor: Joi.string().hex().length(24),
  major: Joi.string().valid(...MAJORS),
  currentSemester: Joi.number().integer().min(1).max(12),
  academicStanding: Joi.string().valid(...ACADEMIC_STANDINGS),
  workflowStatus: Joi.string().valid(...WORKFLOW_STATUS_VALUES),
  blockingStep: Joi.string().valid(...BLOCKING_STEPS, BLOCKING_STEP_NONE),
  accountStatus: Joi.string().valid(...ACCOUNT_STATUS_VALUES),
});

// REQ-009: the Student `_id` in GET /api/students/:id.
export const studentIdParams = Joi.object({
  id: Joi.string().hex().length(24).required(),
});
