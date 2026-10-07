import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/schedule.controller.js';
import { ROLES, STUDENT_ID_REGEX, STUDENT_ROLES } from '../config/constants.js';

// Mounted automatically at /api/schedules
const router = Router();

const objectId = (name) =>
  Joi.string()
    .hex()
    .length(24)
    .messages({
      'string.hex': `${name} must be a valid id`,
      'string.length': `${name} must be a valid id`,
    });
const termQuery = Joi.object({ termId: objectId('termId') });
const pdfQuery = termQuery.keys({
  disposition: Joi.string().valid('attachment', 'inline').default('attachment'),
});
const offeringParams = Joi.object({ offeringId: objectId('offeringId').required() });
const studentParams = Joi.object({
  studentId: Joi.string()
    .pattern(STUDENT_ID_REGEX)
    .required()
    .messages({ 'string.pattern.base': 'Student ID must look like 64-12345' }),
});

const students = authorize(...STUDENT_ROLES);
const staff = authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR);

// REQ-031: a student's own weekly schedule
router.get('/me', authenticate, students, validate(termQuery, 'query'), controller.getMine);
// REQ-032: registered courses, credit hours and total
router.get(
  '/me/courses',
  authenticate,
  students,
  validate(termQuery, 'query'),
  controller.getMyCourses,
);
// REQ-033: one registered course's lecture, tutorial and lab details
router.get(
  '/me/courses/:offeringId',
  authenticate,
  students,
  validate(offeringParams, 'params'),
  validate(termQuery, 'query'),
  controller.getMyCourse,
);
// REQ-049: download (or open to print) the processed schedule as a PDF
router.get(
  '/me/pdf',
  authenticate,
  students,
  validate(pdfQuery, 'query'),
  controller.downloadMyPdf,
);
// REQ-031: advisors, coordinators and administrators view a student's weekly schedule
router.get(
  '/students/:studentId',
  authenticate,
  staff,
  validate(studentParams, 'params'),
  validate(termQuery, 'query'),
  controller.getStudents,
);

export default router;
