import Joi from 'joi';
import { ACADEMIC_YEAR_REGEX, TERM_SEASONS } from '../config/constants.js';

// Preserve the input offset so timezone-less dates cannot be normalized to UTC.
const timestampSchema = Joi.string()
  .isoDate()
  .pattern(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  .strict()
  .messages({
    'string.isoDate': '{{#label}} must be a valid ISO timestamp',
    'string.pattern.base': '{{#label}} must include a time and timezone (Z or +/-HH:mm)',
  });

const termFields = {
  academicYear: Joi.string().trim().pattern(ACADEMIC_YEAR_REGEX),
  season: Joi.string().valid(...TERM_SEASONS),
  termStart: timestampSchema,
  termEnd: timestampSchema,
  teachingStart: timestampSchema,
  teachingEnd: timestampSchema,
  advisingDeadline: timestampSchema,
  swapDeadline: timestampSchema,
};

// Creation requires every field; updates require at least one recognized field.
export const createTermSchema = Joi.object(termFields).prefs({ presence: 'required' });
export const updateTermSchema = Joi.object(termFields).min(1).required();

export const termIdSchema = Joi.object({
  termId: Joi.string().hex().length(24).required(),
});
