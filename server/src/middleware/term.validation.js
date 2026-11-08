import Joi from 'joi';
import { ACADEMIC_YEAR_REGEX, TERM_SEASONS } from '../config/constants.js';

// Reject impossible calendar dates before JavaScript can roll them into another month.
function validateCalendarDate(value, helpers) {
  const dateParts = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})T/.exec(value);
  if (!dateParts) return helpers.error('string.isoDate');
  const year = Number(dateParts[1]);
  const month = Number(dateParts[2]);
  const day = Number(dateParts[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]) {
    return helpers.error('string.isoDate');
  }
  return value;
}

// Preserve the input offset so timezone-less dates cannot be normalized to UTC.
const timestampSchema = Joi.string()
  .isoDate()
  .pattern(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  .custom(validateCalendarDate)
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

// Bound pagination so even the largest permitted page produces a safe integer offset.
export const listTermsSchema = Joi.object({
  page: Joi.number()
    .integer()
    .min(1)
    .max(Math.floor(Number.MAX_SAFE_INTEGER / 100))
    .default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

export const termIdSchema = Joi.object({
  termId: Joi.string().hex().length(24).required(),
});
