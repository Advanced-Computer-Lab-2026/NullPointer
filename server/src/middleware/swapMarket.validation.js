import Joi from 'joi';
import {
  SWAP_MARKET,
  SWAP_MATCH_STATUS_VALUES,
  SWAP_MATCH_TYPE_VALUES,
} from '../config/constants.js';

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

// ---- Student routes (SM-01, SM-02, SM-07) ----
const optionalTermId = Joi.string()
  .pattern(/^[a-f\d]{24}$/i)
  .messages({ '*': termIdMessage });

const chooseMessage = `Choose 1 to ${SWAP_MARKET.MAX_PREFERENCES} groups`;
const groupIdMessage = 'Each chosen group must be a valid group';

// The ranked groups, most wanted first: [{ templateId, autoAccept }]. The place in the list is the rank.
const preferences = Joi.array()
  .items(
    Joi.object({
      templateId: Joi.string()
        .pattern(/^[a-f\d]{24}$/i)
        .required()
        .messages({ '*': groupIdMessage }),
      autoAccept: Joi.boolean()
        .default(false)
        .messages({ '*': 'Auto-accept must be true or false' }),
    }),
  )
  .min(1)
  .max(SWAP_MARKET.MAX_PREFERENCES)
  .unique('templateId')
  .required()
  .messages({
    'any.required': chooseMessage,
    'array.base': chooseMessage,
    'array.min': chooseMessage,
    'array.max': chooseMessage,
    'array.unique': 'Each group can be chosen only once',
  });

// SM-01: the term whose eligible groups the join form shows.
export const eligibleGroupsQuerySchema = Joi.object({ term: termId });

// SM-01: joining the marketplace.
export const createSwapEntrySchema = Joi.object({ term: termId, preferences });

// SM-02: replacing the ranked groups of my searching entry (term only narrows which entry).
export const updateSwapEntrySchema = Joi.object({ term: optionalTermId, preferences });

// SM-02: leaving the marketplace.
export const withdrawSwapEntrySchema = Joi.object({ term: optionalTermId });

// SM-07: my entry, optionally in one term.
export const myEntryQuerySchema = Joi.object({ term: optionalTermId });
