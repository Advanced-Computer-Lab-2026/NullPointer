import { Router } from 'express';
import Joi from 'joi';
import { ACADEMIC_YEAR_REGEX, ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/academicHistory.controller.js';

// Mounted automatically at /api/academic-history
const router = Router();

// "me" (own history), a Student _id, or a student ID such as 64-10001.
const refParams = Joi.object({
  ref: Joi.string()
    .trim()
    .pattern(/^(me|[a-f\d]{24}|\d{2}-\d{4,5})$/i)
    .required()
    .messages({
      'string.pattern.base': 'Use "me", a student record id or a student ID like 64-10001',
    }),
});
const yearQuery = Joi.object({
  academicYear: Joi.string().pattern(ACADEMIC_YEAR_REGEX).required().messages({
    'string.pattern.base': 'Academic year must look like 2026/2027',
    'any.required': 'Academic year is required',
  }),
});

const viewers = [authenticate, authorize(ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR)];
const staff = [authenticate, authorize(ROLES.ADVISOR, ROLES.COORDINATOR)];

router.get(
  '/:ref/mandatory-candidates',
  ...staff,
  validate(refParams, 'params'),
  controller.getMandatoryCandidates,
); // REQ-061

router.get('/:ref', ...viewers, validate(refParams, 'params'), controller.getHistory); // REQ-054
router.get(
  '/:ref/transcript',
  ...viewers,
  validate(refParams, 'params'),
  validate(yearQuery, 'query'),
  controller.getTranscript,
); // REQ-055
router.get(
  '/:ref/transcript/pdf',
  ...viewers,
  validate(refParams, 'params'),
  validate(yearQuery, 'query'),
  controller.downloadTranscriptPdf,
); // REQ-056

export default router;
