import Joi from 'joi';
import { SWAP_MATCH_STATUS_VALUES, SWAP_MATCH_TYPE_VALUES } from '../config/constants.js';

// Sprint 3, Smart Swap Marketplace: request validation for /api/swap-market.
const termIdMessage = 'Term is not a valid id';

const termId = Joi.string()
  .pattern(/^[a-f\d]{24}$/i)
  .required()
  .messages({
    'any.required': termIdMessage,
    'string.base': termIdMessage,
    'string.empty': termIdMessage,
    'string.pattern.base': termIdMessage,
  });

const pageFields = {
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .messages({ '*': 'Limit must be a whole number of 1 or more' }),
};

// SM-08: the term of the overview.
export const swapMarketTermQuerySchema = Joi.object({ term: termId });

// SM-08: the matches list of a term, filtered by status and type.
export const swapMatchesQuerySchema = Joi.object({
  term: termId,
  status: Joi.string()
    .valid(...SWAP_MATCH_STATUS_VALUES)
    .allow('')
    .messages({ '*': `Status must be one of ${SWAP_MATCH_STATUS_VALUES.join(', ')}` }),
  type: Joi.string()
    .valid(...SWAP_MATCH_TYPE_VALUES)
    .allow('')
    .messages({ '*': `Type must be one of ${SWAP_MATCH_TYPE_VALUES.join(', ')}` }),
  ...pageFields,
});

// SM-08: the term to run matching for.
export const runSwapMatchingSchema = Joi.object({ term: termId });

// SM-04: the match to act on, from the URL (for the student match routes).
export const swapMatchIdParamsSchema = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': 'Swap match is not a valid id' }),
});

// SM-04: declining a match, optionally staying in the marketplace.
export const declineSwapMatchSchema = Joi.object({
  keepSearching: Joi.boolean()
    .default(false)
    .messages({ '*': 'keepSearching must be true or false' }),
});
