import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/advisingSchedule.controller.js';
import { ROLES, STUDENT_ID_REGEX, ALTERNATING_WEEKS } from '../config/constants.js';

// Mounted automatically at /api/advising-schedules
const router = Router();

const objectId = (name) =>
  Joi.string()
    .hex()
    .length(24)
    .messages({
      'string.hex': `${name} must be a valid id`,
      'string.length': `${name} must be a valid id`,
    });
const termId = objectId('termId');
const studentParams = Joi.object({
  studentId: Joi.string()
    .pattern(STUDENT_ID_REGEX)
    .required()
    .messages({ 'string.pattern.base': 'Student ID must look like 64-12345' }),
});
const termQuery = Joi.object({ termId });
const createBody = Joi.object({ termId });
// REQ-074: the picked slots so far (may be incomplete) and the version the editor loaded
const saveBody = Joi.object({
  termId,
  entries: Joi.array()
    .items(
      Joi.object({
        offeringId: objectId('offeringId').required(),
        slotId: objectId('slotId').required(),
        week: Joi.string()
          .valid(...ALTERNATING_WEEKS)
          .allow(null)
          .default(null),
      }),
    )
    .max(60)
    .required(),
  version: Joi.date().iso().required(),
});
// REQ-080/081: the version the editor loaded, so a schedule changed meanwhile is not moved on by mistake
const readyBody = Joi.object({ termId, version: Joi.date().iso().required() });
// REQ-075: one offering of the draft's term
const offeringParams = studentParams.keys({ offeringId: objectId('offeringId').required() });
// REQ-082: the version the editor loaded and the reason for reopening (required)
const reopenBody = Joi.object({
  termId,
  version: Joi.date().iso().required(),
  reason: Joi.string().trim().min(5).max(500).required().messages({
    'any.required': 'Give a reason for reopening the schedule',
    'string.empty': 'Give a reason for reopening the schedule',
    'string.min': 'The reason must be at least 5 characters',
    'string.max': 'The reason can be at most 500 characters',
  }),
});

// Advisors (for their assigned students) and Coordinators (for anyone) build advising schedules
const builders = authorize(ROLES.ADVISOR, ROLES.COORDINATOR);

// REQ-062: the student, the term being advised, their preferences and their current schedule
router.get(
  '/students/:studentId',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(termQuery, 'query'),
  controller.getSetup,
);
// REQ-062: create an open draft schedule for the advising student
router.post(
  '/students/:studentId',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(createBody),
  controller.createDraft,
);
// REQ-074: open the saved draft to continue editing it
router.get(
  '/students/:studentId/draft',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(termQuery, 'query'),
  controller.getDraft,
);
// REQ-074: save the draft as it is now, even if it is still incomplete
// REQ-076/077/078: the slots assigned, changed or removed since the last save take or give back their seats
router.put(
  '/students/:studentId/draft',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(saveBody),
  controller.saveDraft,
);
// REQ-080: mark a complete and valid draft Ready for Student Review
router.post(
  '/students/:studentId/draft/ready',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(readyBody),
  controller.markReady,
);
// REQ-081: process (finalize) a schedule that is ready for the student's review
router.post(
  '/students/:studentId/draft/process',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(readyBody),
  controller.processSchedule,
);

// REQ-075: select a course and view its lecture, tutorial and lab slots with remaining capacities
router.get(
  '/students/:studentId/draft/offerings/:offeringId',
  authenticate,
  builders,
  validate(offeringParams, 'params'),
  validate(termQuery, 'query'),
  controller.getOfferingSlots,
);
// REQ-079: view all validation issues of the saved schedule before processing it
router.get(
  '/students/:studentId/draft/validation',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(termQuery, 'query'),
  controller.getValidation,
);
// REQ-082: reopen a processed schedule (back to draft) and give a reason
router.post(
  '/students/:studentId/draft/reopen',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(reopenBody),
  controller.reopenSchedule,
);

export default router;
