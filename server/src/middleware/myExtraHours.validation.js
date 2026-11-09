import Joi from 'joi';

const idMessage = 'Extra-hours request id is not valid';

// REQ-088: the :id in /api/my-extra-hours/:id must be a MongoDB id.
export const requestIdParamsSchema = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({
      'any.required': idMessage,
      'string.base': idMessage,
      'string.empty': idMessage,
      'string.pattern.base': idMessage,
    }),
});

// REQ-088: ?page= and ?limit= for the list. Both optional; parsePage() fills safe defaults.
export const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(100)
    .messages({ '*': 'Limit must be a whole number from 1 to 100' }),
});
