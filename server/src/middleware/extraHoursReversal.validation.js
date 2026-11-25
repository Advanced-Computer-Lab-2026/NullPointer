import Joi from 'joi';
import { CANCELLATION_REQUEST_STATUS_VALUES } from '../config/constants.js';

// REQ-102: input of the Coordinator's and Administrator's cancellation-request endpoints. Owner: Omar Ahmed.

export const NOTE_MAX = 500;

// ?page=&limit=&status=&studentId= for the list. All optional; parsePage() fills safe defaults.
export const reversalListQuery = Joi.object({
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(100)
    .messages({ '*': 'Limit must be a whole number from 1 to 100' }),
  status: Joi.string()
    .valid(...CANCELLATION_REQUEST_STATUS_VALUES)
    .messages({ '*': 'Status must be pending, approved, rejected or withdrawn' }),
  studentId: Joi.string()
    .trim()
    .max(10)
    .pattern(/^[\d-]*$/)
    .allow('')
    .messages({ '*': 'Student ID can only contain digits and a dash, like 64-12345' }),
});

// The cancellation request id in the URL.
export const reversalIdParams = Joi.object({
  id: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({ '*': 'Cancellation request id must be a 24-character id' }),
});

// Approving: an optional note for the student.
export const approveBody = Joi.object({
  note: Joi.string()
    .trim()
    .max(NOTE_MAX)
    .allow('')
    .messages({ 'string.max': `The note is at most ${NOTE_MAX} characters` }),
});

// Rejecting: the note is required, so the student knows why.
export const rejectBody = Joi.object({
  note: Joi.string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .required()
    .messages({
      'string.empty': 'Write why the cancellation is rejected',
      'any.required': 'Write why the cancellation is rejected',
      'string.base': 'Write why the cancellation is rejected',
      'string.max': `The note is at most ${NOTE_MAX} characters`,
    }),
});
