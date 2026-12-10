import Joi from 'joi';
import { STUDENT_ID_REGEX } from '../config/constants.js';

// Schedule agent (extra feature): request validation.

const studentId = Joi.string().trim().pattern(STUDENT_ID_REGEX).required().messages({
  'string.pattern.base': 'Student IDs look like 64-10001',
  'any.required': 'Student ID is required',
});

// /students/:studentId/...
export const agentStudentParams = Joi.object({ studentId });

// /students/:studentId/actions/:actionId
export const agentActionParams = Joi.object({
  studentId,
  actionId: Joi.string().trim().uuid().required().messages({ '*': 'Unknown change' }),
});

// POST /students/:studentId/messages
export const agentMessageBody = Joi.object({
  text: Joi.string().trim().min(1).max(2000).required().messages({
    'string.empty': 'Type a question first',
    'any.required': 'Type a question first',
    'string.max': 'Keep the question under 2000 characters',
  }),
});

// POST /students/:studentId/actions/:actionId
export const agentDecisionBody = Joi.object({
  decision: Joi.string()
    .valid('confirm', 'cancel')
    .required()
    .messages({ '*': 'Choose confirm or cancel' }),
});
