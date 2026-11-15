import Joi from 'joi';
import { LISTED_STATUSES } from '../services/settlementReversal.service.js';

// REQ-102: input of the Coordinator's and Administrator's settlement reversal endpoints. Owner: Omar Ahmed.

export const REASON_MAX = 500;

// ?page=&limit=&status=&studentId= for the list. All optional; parsePage() fills safe defaults.
export const reversalListQuery = Joi.object({
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(100)
    .messages({ '*': 'Limit must be a whole number from 1 to 100' }),
  status: Joi.string()
    .valid(...LISTED_STATUSES)
    .messages({ '*': 'Status must be paid, deferred to next installment, refunded or cancelled' }),
  studentId: Joi.string()
    .trim()
    .max(10)
    .pattern(/^[\d-]*$/)
    .allow('')
    .messages({ '*': 'Student ID can only contain digits and a dash, like 64-12345' }),
});

// The request id in the URL.
export const reversalIdParams = Joi.object({
  id: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({ '*': 'Request id must be a 24-character id' }),
});

// Why the request was cancelled; kept in the reversal history and shown to the student.
export const reverseBody = Joi.object({
  reason: Joi.string()
    .trim()
    .min(1)
    .max(REASON_MAX)
    .required()
    .messages({
      'string.empty': 'Write the reason for the refund or cancellation',
      'any.required': 'Write the reason for the refund or cancellation',
      'string.max': `The reason is at most ${REASON_MAX} characters`,
      'string.base': 'Write the reason for the refund or cancellation',
    }),
});
