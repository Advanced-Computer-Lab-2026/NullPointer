import Joi from 'joi';

// REQ-097: ?page= and ?limit= for the payment history. Both optional; parsePage() fills safe defaults.
export const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(100)
    .messages({ '*': 'Limit must be a whole number from 1 to 100' }),
});
