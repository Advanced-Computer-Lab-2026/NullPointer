import { Router } from 'express';
import Joi from 'joi';
import { COURSE_CODE_REGEX, ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { create } from '../controllers/exitExamRequest.controller.js';

// Mounted automatically at /api/exit-exam-requests (REQ-108: an advisor requests an exit exam). Owner: Zeiad.
// Any advisor may ask for any advising student, like creating a graduation plan (REQ-103).
const router = Router();

// The student (a Student _id or a student ID such as 64-10001), exactly ONE course (a string, not a list), and why.
const createExitExamRequestSchema = Joi.object({
  studentId: Joi.string().trim().required().messages({
    'any.required': 'Choose the student to request the exit exam for',
    'string.base': 'Student must be a student ID such as 64-10001',
    'string.empty': 'Choose the student to request the exit exam for',
  }),
  courseCode: Joi.string().trim().pattern(COURSE_CODE_REGEX).required().messages({
    'any.required': 'Choose the course for the exit exam',
    'string.base': 'Choose exactly one course for the exit exam',
    'string.empty': 'Choose the course for the exit exam',
    'string.pattern.base': 'Course codes look like CSEN 601',
  }),
  reason: Joi.string().trim().required().messages({
    'any.required': 'Write the reason for the exit exam',
    'string.base': 'The reason must be text',
    'string.empty': 'Write the reason for the exit exam',
  }),
});

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(createExitExamRequestSchema),
  create,
); // REQ-108

export default router;
