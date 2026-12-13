import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/advisorAvailability.controller.js';
import { ADVISOR_MEETING_RULES, ROLES, SLOT_TIME_REGEX } from '../config/constants.js';

// Advisor office hours: an Advisor's dated, one-time availability. Mounted automatically at /api/advisor-availability.
// Owner: Omar Ahmed.
const router = Router();

const time = (label) =>
  Joi.string()
    .pattern(SLOT_TIME_REGEX)
    .required()
    .messages({ 'string.pattern.base': `${label} must be a time like 10:30` });

const saveBody = Joi.object({
  windows: Joi.array()
    .items(
      Joi.object({
        date: Joi.string()
          .pattern(/^\d{4}-\d{2}-\d{2}$/)
          .required()
          .messages({ 'string.pattern.base': 'date must be a date like 2026-12-19' }),
        startTime: time('startTime'),
        endTime: time('endTime'),
      }),
    )
    .max(ADVISOR_MEETING_RULES.maxWindowsPerAdvisor)
    .required(),
});

router.use(authenticate, authorize(ROLES.ADVISOR));

router.get('/', controller.getMine);
router.put('/', validate(saveBody), controller.saveMine);

export default router;
