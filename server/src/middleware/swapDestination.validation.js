import Joi from 'joi';

const termIdMessage = 'Term is not a valid id';

// REQ-034: one pattern rule so a bad term id gives a single readable message.
export const swapDestinationsQuerySchema = Joi.object({
  term: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({
      'any.required': termIdMessage,
      'string.base': termIdMessage,
      'string.empty': termIdMessage,
      'string.pattern.base': termIdMessage,
    }),
});
