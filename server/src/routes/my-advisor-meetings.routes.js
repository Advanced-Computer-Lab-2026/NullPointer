import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/myAdvisorMeetings.controller.js';
import { ADVISOR_MEETING_RULES, ROLES } from '../config/constants.js';

// Advisor office hours, student side: free times, booking, cancelling and rescheduling.
// Mounted automatically at /api/my-advisor-meetings. Owner: Omar Ahmed.
const router = Router();

const idParams = Joi.object({
  id: Joi.string().hex().length(24).required().messages({
    'string.hex': 'id must be a valid id',
    'string.length': 'id must be a valid id',
  }),
});
const listQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});
const timeBody = Joi.object({
  startAt: Joi.date()
    .iso()
    .required()
    .messages({ 'date.format': 'startAt must be a date and time' }),
});
const cancelBody = Joi.object({
  reason: Joi.string().trim().max(ADVISOR_MEETING_RULES.noteMaxLength).allow(''),
});

router.use(authenticate, authorize(ROLES.ADVISING_STUDENT));

router.get('/slots', controller.slots);
router.get('/', validate(listQuery, 'query'), controller.list);
router.post('/', validate(timeBody), controller.book);
router.post('/:id/cancel', validate(idParams, 'params'), validate(cancelBody), controller.cancel);
router.post(
  '/:id/reschedule',
  validate(idParams, 'params'),
  validate(timeBody),
  controller.reschedule,
);

export default router;
