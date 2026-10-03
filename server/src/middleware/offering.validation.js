import Joi from 'joi';
import {
  MAJORS,
  SLOT_DAYS,
  SLOT_TIME_REGEX,
  SLOT_TYPES,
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

// Requires a lecture in all four allowed course configurations.
function validateLectureSlots(slots, helpers) {
  // Check whether the submitted slots include at least one lecture.
  if (!slots.some((slot) => slot.type === SLOT_TYPES.LECTURE)) {
    return helpers.message('At least one lecture slot is required');
  }
  return slots;
}

export const createOfferingSchema = Joi.object({
  // #TODO REQ-018: replace code/name stub input with an existing catalogue Course ObjectId.
  // Do not normalize curriculum codes; they must retain their exact case and spacing.
  course: Joi.object({
    code: Joi.string().pattern(/\S/).required(),
    name: Joi.string().trim().required(),
  }).required(),
  term: Joi.string().hex().length(24).required(),
  // #TODO: change name validation when the instructor reference contract is defined.
  instructors: Joi.array().items(Joi.string().trim().required()).min(1).required(),
  eligibleGroups: Joi.array().items(eligibleGroupSchema).min(1).required(),
  isPublished: Joi.boolean().strict().required(),
  slots: Joi.array().items(slotSchema).min(1).custom(validateLectureSlots).required(),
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
