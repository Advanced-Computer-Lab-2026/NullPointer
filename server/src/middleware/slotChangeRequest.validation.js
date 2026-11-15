import Joi from 'joi';
import {
  PREFERENCE_NOTE_MAX,
  SLOT_CHANGE_STATUS,
  SLOT_CHANGE_STATUS_VALUES,
} from '../config/constants.js';

const objectId = (message) =>
  Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': message });

// REQ-040: the slot to change (its offering and slot id, from the student's schedule) and an optional note. The
// course and component type are read from the schedule entry on the server.
export const createSlotChangeRequestSchema = Joi.object({
  offeringId: objectId('Choose a slot from your schedule'),
  slotId: objectId('Choose a slot from your schedule'),
  preferenceNote: Joi.string()
    .trim()
    .allow('')
    .max(PREFERENCE_NOTE_MAX)
    .messages({
      'string.base': 'The preference note must be text',
      'string.max': `The preference note can be at most ${PREFERENCE_NOTE_MAX} characters`,
    }),
});

// REQ-041: the page of my requests (parsePage applies the defaults and the limit cap).
export const listSlotChangeRequestsQuerySchema = Joi.object({
  q: Joi.string()
    .trim()
    .allow('')
    .max(100)
    .messages({ 'string.base': 'Search must be text', 'string.max': 'Search can be at most 100 characters' }),
  page: Joi.number().integer().min(1).messages({ '*': 'Page must be a whole number of 1 or more' }),
  limit: Joi.number()
    .integer()
    .min(1)
    .messages({ '*': 'Limit must be a whole number of 1 or more' }),
  status: Joi.string().valid(...SLOT_CHANGE_STATUS_VALUES),
  advisorId: Joi.string().hex().length(24),
  courseCode: Joi.string().trim().allow('').max(100),
  submittedFrom: Joi.date().iso(),
  submittedTo: Joi.date().iso(),
}).custom((value, helpers) => {
  if (value.submittedFrom && value.submittedTo && value.submittedFrom > value.submittedTo) {
    return helpers.message('Submission start date must be on or before the end date');
  }
  return value;
});

// REQ-042: the request to withdraw, from the URL.
export const slotChangeRequestIdParamsSchema = Joi.object({
  id: objectId('Slot-change request is not a valid id'),
});

// REQ-048: approving requires one exact replacement slot; a response note is optional for either decision.
export const decideSlotChangeRequestSchema = Joi.object({
  decision: Joi.string()
    .valid(SLOT_CHANGE_STATUS.APPROVED, SLOT_CHANGE_STATUS.REJECTED)
    .required()
    .messages({
      'any.only': 'Decision must be approved or rejected',
      'any.required': 'Choose approve or reject',
    }),
  replacementSlotId: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .when('decision', {
      is: SLOT_CHANGE_STATUS.APPROVED,
      then: Joi.required().messages({
        'any.required': 'Choose an available replacement slot before approving',
        'string.pattern.base': 'Replacement slot is not a valid id',
      }),
      otherwise: Joi.forbidden().messages({
        'any.unknown': 'A replacement slot is only used when approving',
      }),
    }),
  responseNote: Joi.string()
    .trim()
    .allow('')
    .max(PREFERENCE_NOTE_MAX)
    .default('')
    .messages({
      'string.base': 'The response note must be text',
      'string.max': `The response note can be at most ${PREFERENCE_NOTE_MAX} characters`,
    }),
});
