import Joi from 'joi';
import { SETTLEMENT_OPTION_VALUES } from '../config/constants.js';

// REQ-090, 092, 097: ?page= and ?limit= for the student's lists. Both optional; parsePage() fills safe defaults.
export const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(100)
    .messages({ '*': 'Limit must be a whole number from 1 to 100' }),
});

// REQ-090, 092: the request id in the URL.
export const requestIdParams = Joi.object({
  id: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({ '*': 'Request id must be a 24-character id' }),
});

// REQ-090: the settlement option the student chooses.
export const chooseOptionSchema = Joi.object({
  option: Joi.string()
    .valid(...SETTLEMENT_OPTION_VALUES)
    .required()
    .messages({ '*': 'Choose pay now or next installment' }),
});

// REQ-091, 093: the Stripe Checkout session id of a card payment (sandbox only: "cs_test_...").
export const confirmCardSchema = Joi.object({
  sessionId: Joi.string()
    .pattern(/^cs_test_[A-Za-z0-9]+$/)
    .max(255)
    .required()
    .messages({ '*': 'The card payment reference is missing or not valid' }),
});

// REQ-094: the payment record id in the URL.
export const recordIdParams = Joi.object({
  id: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({ '*': 'Record id must be a 24-character id' }),
});
