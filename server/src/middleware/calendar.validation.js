import Joi from 'joi';
import { CALENDAR_PROVIDER_VALUES } from '../config/constants.js';

// REQ-116: input of the /api/calendar endpoints.

const providerMessage = `Calendar provider must be one of: ${CALENDAR_PROVIDER_VALUES.join(', ')}`;

export const providerParamsSchema = Joi.object({
  provider: Joi.string()
    .valid(...CALENDAR_PROVIDER_VALUES)
    .required()
    .messages({ 'any.only': providerMessage, 'any.required': providerMessage, 'string.base': providerMessage }),
});

const required = (label) => ({
  'any.required': `${label} is missing. Connect again from My schedule.`,
  'string.empty': `${label} is missing. Connect again from My schedule.`,
  'string.base': `${label} is missing. Connect again from My schedule.`,
});

// The answer Google sends back to My schedule. Only the one-time code and the state are accepted:
// the platform never asks for the calendar password, so any password-like field is refused outright.
export const connectBodySchema = Joi.object({
  code: Joi.string().trim().max(2048).required().messages(required('The sign-in code')),
  state: Joi.string().trim().max(4096).required().messages(required('The sign-in check')),
}).pattern(
  /pass/i,
  Joi.any()
    .forbidden()
    .messages({
      'any.unknown': 'Never send your calendar password. Sign in on the calendar provider’s own page instead.',
    }),
);
