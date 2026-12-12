import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  listAdvisorMeetingsQuerySchema,
  meetingIdParamsSchema,
  meetingNoteSchema,
  meetingOutcomeSchema,
} from '../middleware/advisorMeetings.validation.js';
import * as controller from '../controllers/advisorMeetings.controller.js';
import { ROLES } from '../config/constants.js';

// Advisor office hours, advisor side: the meetings list, attended / no-show and the note per meeting.
// Mounted automatically at /api/advisor-meetings.
const router = Router();

router.use(authenticate, authorize(ROLES.ADVISOR));

router.get('/', validate(listAdvisorMeetingsQuerySchema, 'query'), controller.list);
router.patch(
  '/:id/outcome',
  validate(meetingIdParamsSchema, 'params'),
  validate(meetingOutcomeSchema),
  controller.setOutcome,
);
router.patch(
  '/:id/note',
  validate(meetingIdParamsSchema, 'params'),
  validate(meetingNoteSchema),
  controller.setNote,
);

export default router;
