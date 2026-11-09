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

// REQ-083: request extra credit hours validation schema
const extraCreditBody = Joi.object({
  termId,
  courses: Joi.array()
    .items(
      Joi.object({
        courseId: objectId('courseId').required(),
        hours: Joi.number().integer().min(1).max(8).required(),
        isRepeated: Joi.boolean().required(),
      }),
    )
    .min(1)
    .required(),
  requestedHours: Joi.number().integer().min(1).max(10).required(),
});

// REQ-084: optional filters for the Coordinator's list of extra-hours requests
const extraCreditListQuery = Joi.object({
  termId,
  decision: Joi.string().valid('pending', 'approved', 'rejected'),
});

// Advisors (for their assigned students) and Coordinators (for anyone) build advising schedules
const builders = authorize(ROLES.ADVISOR, ROLES.COORDINATOR);

// REQ-084: every extra-hours request with its details (Coordinator only)
router.get(
  '/extra-credit-requests',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(extraCreditListQuery, 'query'),
  controller.listExtraCreditRequests,
);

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
// REQ-083: request extra credit hours for an advising student
router.post(
  '/students/:studentId/extra-credit',
  authenticate,
  builders,
  validate(studentParams, 'params'),
  validate(extraCreditBody),
  controller.requestExtraCredit,
);

export default router;