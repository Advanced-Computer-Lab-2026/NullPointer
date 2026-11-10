import { Router } from 'express';
import Joi from 'joi';
import { COURSE_CODE_REGEX, ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { PLAN_SEASONS } from '../services/graduationPlan.service.js';
import * as controller from '../controllers/graduationPlan.controller.js';

// Mounted automatically at /api/graduation-plans (REQ-103 to 107, 113). Owner: Zeiad.
const router = Router();

// One planned term as the advisor chooses it. Order and credit hours are never sent: the server works them out.
const termSchema = Joi.object({
  season: Joi.string()
    .valid(...PLAN_SEASONS)
    .required()
    .messages({
      'any.only': `Season must be one of ${PLAN_SEASONS.join(', ')}`,
      'any.required': 'Choose a season for every term',
      'string.base': 'Season must be text',
    }),
  courseCodes: Joi.array()
    .items(
      Joi.string().trim().pattern(COURSE_CODE_REGEX).messages({
        'string.pattern.base': 'Course codes look like CSEN 601',
        'string.base': 'Course codes must be text',
        'string.empty': 'Course codes look like CSEN 601',
      }),
    )
    .min(1)
    .required()
    .messages({
      'array.min': 'Put at least one course in every term you send',
      'any.required': 'Choose the courses of every term',
      'array.base': 'Course codes must be a list',
    }),
});

const termsMessages = {
  'array.base': 'Terms must be a list',
  'array.max': `A plan has at most ${PLAN_SEASONS.length} terms: ${PLAN_SEASONS.join(', ')}`,
};

// REQ-103: the student (a Student _id or a student ID such as 64-10001) and the term of every remaining course.
const createGraduationPlanSchema = Joi.object({
  studentId: Joi.string().trim().required().messages({
    'any.required': 'Choose the student to plan for',
    'string.base': 'Student must be a student ID such as 64-10001',
    'string.empty': 'Choose the student to plan for',
  }),
  terms: Joi.array()
    .items(termSchema)
    .min(1)
    .max(PLAN_SEASONS.length)
    .required()
    .messages({
      ...termsMessages,
      'array.min': 'Assign at least one course to a term',
      'any.required': 'Assign the remaining courses to terms',
    }),
});

// REQ-104: a draft may be unfinished, so an empty list of terms is allowed.
const updateGraduationPlanSchema = Joi.object({
  terms: Joi.array()
    .items(termSchema)
    .max(PLAN_SEASONS.length)
    .required()
    .messages({ ...termsMessages, 'any.required': 'Send the terms of the plan' }),
});

const planIdParams = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': 'Graduation plan is not a valid id' }),
});

// A Student _id or a student ID such as 64-10001.
const studentParams = Joi.object({
  studentId: Joi.string()
    .trim()
    .pattern(/^([a-f\d]{24}|\d{2}-\d{4,5})$/i)
    .required()
    .messages({ '*': 'Student must be a student ID such as 64-10001' }),
});

router.get(
  '/exit-exam/:studentId',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(studentParams, 'params'),
  controller.getExitExam,
); // REQ-103: the approved exit exam shown while choosing the terms

router.get(
  '/draft/:studentId',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(studentParams, 'params'),
  controller.getDraft,
); // REQ-103 and REQ-104: the draft saved earlier, opened for editing

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(createGraduationPlanSchema),
  controller.create,
); // REQ-103

router.patch(
  '/:id',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(planIdParams, 'params'),
  validate(updateGraduationPlanSchema),
  controller.update,
); // REQ-104

export default router;
