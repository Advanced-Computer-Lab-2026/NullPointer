import Joi from 'joi';

const termIdMessage = 'Term is not a valid id';
const groupMessage = 'Each desired group must be a whole number of 1 or more';
const chooseGroupMessage = 'Choose at least one desired group';

// A required term id; one message for every way it can be wrong.
const termId = Joi.string()
  .pattern(/^[a-f\d]{24}$/i)
  .required()
  .messages({
    'any.required': termIdMessage,
    'string.base': termIdMessage,
    'string.empty': termIdMessage,
    'string.pattern.base': termIdMessage,
  });

// REQ-035: the body of a new swap request. The current group and schedule are read from the processed record on the
// server, so the student sends only the term and the desired group numbers.
export const createSwapRequestSchema = Joi.object({
  term: termId,
  desiredGroups: Joi.array()
    .items(
      Joi.number().integer().min(1).messages({
        'number.base': groupMessage,
        'number.integer': groupMessage,
        'number.min': groupMessage,
      }),
    )
    .min(1)
    .unique()
    .required()
    .messages({
      'any.required': chooseGroupMessage,
      'array.base': 'Desired groups must be a list of group numbers',
      'array.min': chooseGroupMessage,
      'array.unique': 'Each desired group can be chosen only once',
    }),
});

// REQ-035: the term whose open request (if any) and swap deadline the form needs.
export const currentSwapRequestQuerySchema = Joi.object({ term: termId });

// The page and limit of a list (parsePage applies the defaults and the limit cap).
const pageFields = {
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .messages({ '*': 'Limit must be a whole number of 1 or more' }),
};

// REQ-036: the term to list eligible open requests for, with the page.
export const eligibleSwapRequestsQuerySchema = Joi.object({ term: termId, ...pageFields });

// REQ-038: the page of my swap requests.
export const mySwapRequestsQuerySchema = Joi.object(pageFields);

// REQ-037, REQ-039: the swap request to act on, from the URL.
export const swapRequestIdParamsSchema = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': 'Swap request is not a valid id' }),
});
