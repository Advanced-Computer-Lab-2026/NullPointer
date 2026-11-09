import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/advisingSchedule.controller.js';
import {
  ROLES,
  STUDENT_ID_REGEX,
  ALTERNATING_WEEKS,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_DECISION_VALUES,
  SETTLEMENT_STATUS_VALUES,
  SETTLEMENT_OPTION_VALUES,
} from '../config/constants.js';
import { SETTLEMENT_NOT_STARTED } from '../services/advisingSchedule.service.js';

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
// REQ-085: studentId searches by student ID (a full ID like 64-12345, or part of one like 64-12)
// REQ-086: filter by requesting Advisor (user id), decision, settlement option and settlement status
const extraCreditListQuery = Joi.object({
  termId,
  decision: Joi.string().valid(...EXTRA_HOURS_DECISION_VALUES),
  advisorId: objectId('advisorId'),
  settlementOption: Joi.string().valid(...SETTLEMENT_OPTION_VALUES),
  settlementStatus: Joi.string().valid(...SETTLEMENT_STATUS_VALUES, SETTLEMENT_NOT_STARTED),
  studentId: Joi.string()
    .trim()
    .max(10)
    .pattern(/^[\d-]+$/)
    .allow('')
    .messages({
      'string.pattern.base': 'Student ID can only contain digits and a dash, like 64-12345',
      'string.max': 'Student ID is at most 10 characters, like 64-12345',
    }),
});

// REQ-087: the Coordinator's decision on one extra-hours request, with a response note
const extraCreditDecisionParams = Joi.object({ requestId: objectId('requestId').required() });
const extraCreditDecisionBody = Joi.object({
  decision: Joi.string()
    .valid(EXTRA_HOURS_DECISION.APPROVED, EXTRA_HOURS_DECISION.REJECTED)
    .required()
    .messages({ 'any.only': 'Decision must be approved or rejected' }),
  note: Joi.string().trim().min(1).max(500).required().messages({
    'string.empty': 'Write a response note for the advisor and student',
    'any.required': 'Write a response note for the advisor and student',
    'string.max': 'The response note is at most 500 characters',
  }),
});

// Advisors (for their assigned students) and Coordinators (for anyone) build advising schedules
const builders = authorize(ROLES.ADVISOR, ROLES.COORDINATOR);

// REQ-084/095: extra-hours requests with their details and history. Coordinators see all, Advisors
// their assigned students' requests (and the ones they made), advising students their own.
const requestViewers = authorize(ROLES.COORDINATOR, ROLES.ADVISOR, ROLES.ADVISING_STUDENT);
router.get(
  '/extra-credit-requests',
  authenticate,
  requestViewers,
  validate(extraCreditListQuery, 'query'),
  controller.listExtraCreditRequests,
);
// REQ-095: one extra-hours request with its status and decision history (same viewers as the list).
// Requests saved by early REQ-083 code have no id; the list gives them "<scheduleId>-<position>" instead.
const extraCreditViewParams = Joi.object({
  requestId: Joi.alternatives()
    .try(objectId('requestId'), Joi.string().pattern(/^[a-f\d]{24}-\d{1,3}$/i))
    .required()
    .messages({ 'alternatives.match': 'requestId must be a valid id' }),
});
router.get(
  '/extra-credit-requests/:requestId',
  authenticate,
  requestViewers,
  validate(extraCreditViewParams, 'params'),
  controller.getExtraCreditRequest,
);

// REQ-087: approve or reject one extra-hours request with a response note (Coordinator only)
router.post(
  '/extra-credit-requests/:requestId/decision',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(extraCreditDecisionParams, 'params'),
  validate(extraCreditDecisionBody),
  controller.decideExtraCreditRequest,
);

// REQ-096: the Advisor withdraws a pending extra-hours request (no body)
router.post(
  '/extra-credit-requests/:requestId/withdraw',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(extraCreditDecisionParams, 'params'),
  validate(Joi.object({})),
  controller.withdrawExtraCreditRequest,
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