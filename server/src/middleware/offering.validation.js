import Joi from 'joi';
import {
  MAJORS,
  SLOT_DAYS,
  SLOT_TIME_REGEX,
  SLOT_TYPE_VALUES,
} from '../config/constants.js';

// Checks that a slot ends later on its stated day using the shared HH:mm convention.
function validateSlotTimes(slot, helpers) {
  if (slot.endTime <= slot.startTime) {
    return helpers.message('Slot endTime must be after startTime');
  }
  return slot;
}

const slotSchema = Joi.object({
  type: Joi.string().valid(...SLOT_TYPE_VALUES).required(),
  groupNumber: Joi.number().integer().min(1).required(),
  day: Joi.string().valid(...SLOT_DAYS).required(),
  startTime: Joi.string().pattern(SLOT_TIME_REGEX).required(),
  endTime: Joi.string().pattern(SLOT_TIME_REGEX).required(),
  room: Joi.string().trim().required(),
  maxCapacity: Joi.number().integer().min(1).required(),
  assignedCount: Joi.forbidden(),
  remainingCapacity: Joi.forbidden(),
}).custom(validateSlotTimes);

const eligibleGroupSchema = Joi.object({
  major: Joi.string().valid(...MAJORS).required(),
  semester: Joi.number().integer().min(1).max(12).required(),
});

export const createOfferingSchema = Joi.object({
  course: Joi.string().hex().length(24).required(),
  term: Joi.string().hex().length(24).required(),
  // #TODO: change name validation when the instructor reference contract is defined.
  instructors: Joi.array().items(Joi.string().trim().required()).min(1).required(),
  eligibleGroups: Joi.array().items(eligibleGroupSchema).min(1).required(),
  isPublished: Joi.boolean().strict().required(),
  slots: Joi.array().items(slotSchema).min(1).required(),
}).required();

export const listOfferingsQuerySchema = Joi.object({
  term: Joi.string().hex().length(24).required(),
  // Bound page so the offset remains a safe integer even with the maximum supported limit.
  page: Joi.number().integer().min(1).max(Math.floor(Number.MAX_SAFE_INTEGER / 100)).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
}).required();

export const offeringIdParamsSchema = Joi.object({
  offeringId: Joi.string().hex().length(24).required(),
}).required();

export const slotParamsSchema = Joi.object({
  offeringId: Joi.string().hex().length(24).required(),
  slotId: Joi.string().hex().length(24).required(),
}).required();

// body of PATCH /api/offerings/:offeringId/publication.
export const publicationSchema = Joi.object({
  isPublished: Joi.boolean().strict().required(),
}).required();

// REQ-025: an offering edit may change only its instructors and/or eligible groups.
// Course and term would make it a different offering, publication is REQ-027's endpoint
// and slots are edited one at a time.
export const updateOfferingSchema = Joi.object({
  // #TODO: change name validation when the instructor reference contract is defined.
  instructors: Joi.array().items(Joi.string().trim().required()).min(1),
  eligibleGroups: Joi.array().items(eligibleGroupSchema).min(1),
  course: Joi.forbidden(),
  term: Joi.forbidden(),
  isPublished: Joi.forbidden(),
  slots: Joi.forbidden(),
})
  .min(1)
  .required();

// REQ-025: a slot edit may send any of the slot's own fields. Start-before-end is checked by the
// service after merging with the saved values, because only one of the two times may be sent.
export const updateSlotSchema = Joi.object({
  type: Joi.string().valid(...SLOT_TYPE_VALUES),
  groupNumber: Joi.number().integer().min(1),
  day: Joi.string().valid(...SLOT_DAYS),
  startTime: Joi.string().pattern(SLOT_TIME_REGEX),
  endTime: Joi.string().pattern(SLOT_TIME_REGEX),
  room: Joi.string().trim(),
  maxCapacity: Joi.number().integer().min(1),
  assignedCount: Joi.forbidden(),
  remainingCapacity: Joi.forbidden(),
})
  .min(1)
  .required();
  