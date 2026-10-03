import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/preference.controller.js';
import {
  ROLES,
  PREFERENCE_TYPES as T,
  PREFERENCE_TYPE_VALUES,
  WEEK_DAYS,
  SLOT_TYPE_VALUES,
  TIME_REGEX,
  MAX_PREFERENCES,
  PREFERENCE_NOTE_MAX,
} from '../config/constants.js';

// Mounted automatically at /api/preferences
const router = Router();

const objectId = Joi.string()
  .hex()
  .length(24)
  .messages({
    'string.hex': 'termId must be a valid id',
    'string.length': 'termId must be a valid id',
  });
const day = Joi.string()
  .valid(...WEEK_DAYS)
  .messages({ 'any.only': 'Day must be Saturday to Thursday' });
const time = Joi.string()
  .pattern(TIME_REGEX)
  .messages({ 'string.pattern.base': 'Times use HH:mm, for example 08:15' });
const isDay = Joi.valid(T.PREFERRED_DAY, T.AVOIDED_DAY, T.DESIRED_DAY_OFF);
const isRange = Joi.valid(T.PREFERRED_TIME_RANGE, T.AVOIDED_TIME_RANGE);

// One preference; the fields allowed depend on its type.
const item = Joi.object({
  type: Joi.string()
    .valid(...PREFERENCE_TYPE_VALUES)
    .required(),
  priority: Joi.number().integer().min(1),
  day: Joi.when('type', {
    is: isDay,
    then: day.required(),
    otherwise: Joi.when('type', { is: isRange, then: day, otherwise: Joi.forbidden() }),
  }),
  startTime: Joi.when('type', { is: isRange, then: time.required(), otherwise: Joi.forbidden() }),
  endTime: Joi.when('type', { is: isRange, then: time.required(), otherwise: Joi.forbidden() }),
  groupNumber: Joi.when('type', {
    is: T.PREFERRED_GROUP,
    then: Joi.number().integer().min(1).required(),
    otherwise: Joi.forbidden(),
  }),
  courseCode: Joi.when('type', {
    is: T.PREFERRED_GROUP,
    then: Joi.string().trim().max(20),
    otherwise: Joi.forbidden(),
  }),
  slotType: Joi.when('type', {
    is: T.PREFERRED_GROUP,
    // stored in lowercase like the Offering slots: "Tutorial" is accepted and saved as "tutorial"
    then: Joi.string()
      .lowercase()
      .valid(...SLOT_TYPE_VALUES)
      .messages({ 'any.only': 'Component must be lecture, tutorial or lab' }),
    otherwise: Joi.forbidden(),
  }),
});

const saveSchema = Joi.object({
  termId: objectId,
  items: Joi.array().items(item).max(MAX_PREFERENCES).default([]),
  note: Joi.string().trim().allow('').max(PREFERENCE_NOTE_MAX).default(''),
});
const termQuery = Joi.object({ termId: objectId });

// REQ-057: only advising students submit preferences
router.get(
  '/me',
  authenticate,
  authorize(ROLES.ADVISING_STUDENT),
  validate(termQuery, 'query'),
  controller.getMine,
);
router.put(
  '/me',
  authenticate,
  authorize(ROLES.ADVISING_STUDENT),
  validate(saveSchema),
  controller.saveMine,
);

export default router;