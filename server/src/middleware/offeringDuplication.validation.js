import Joi from 'joi';

// REQ-024: copies a previous, existing term into a separately selected target term.
export const duplicateOfferingsSchema = Joi.object({
  sourceTermId: Joi.string().hex().length(24).required(),
  targetTermId: Joi.string().hex().length(24).required().invalid(Joi.ref('sourceTermId')),
}).required();
