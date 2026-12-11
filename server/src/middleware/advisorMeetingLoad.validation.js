import Joi from 'joi';
import { isCalendarDate } from '../utils/localDay.js';

// Joi schema of the meeting load per advisor. from and to are calendar days ("2026-12-13"), both included.

const day = (label) =>
  Joi.string()
    .custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('any.invalid')))
    .messages({ '*': `${label} must be a valid date` });

export const advisorMeetingLoadQuerySchema = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  from: day('Start date'),
  to: day('End date'),
}).custom((value, helpers) => {
  if (value.from && value.to && value.from > value.to) {
    return helpers.message('Start date must be on or before the end date');
  }
  return value;
});
