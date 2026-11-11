import { Router } from 'express';
import Joi from 'joi';
import { COURSE_CODE_REGEX, ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { PLAN_SEASONS, PROGRAM_SEMESTERS } from '../services/graduationPlan.service.js';
import { remainingTerms } from '../services/graduationPlanRules.js';
import * as controller from '../controllers/graduationPlanSave.controller.js';

// Mounted automatically at /api/graduation-plan-drafts (REQ-103: create a draft plan). Owner: Zeiad.
// Updating a draft is in graduation-plan-updates.routes.js; reading terms, the exit exam and the saved draft is in
// graduation-plans.routes.js. The term schema below is shared with the update route.
const router = Router();

// The most terms a plan can have: everything after semester 1 (Spring and Summer of every even semester, Winter of
// every odd one).
export const MAX_PLAN_TERMS = remainingTerms(1, null).length;

// One planned term as the advisor chooses it: its season and semester. Order and credit hours are never sent: the
// server works them out. Whether the term is one of the student's remaining terms is checked by the service.
export const termSchema = Joi.object({
  season: Joi.string()
    .valid(...PLAN_SEASONS)
    .required()
    .messages({
      'any.only': `Season must be one of ${PLAN_SEASONS.join(', ')}`,
      'any.required': 'Choose a season for every term',
      'string.base': 'Season must be text',
    }),
  semester: Joi.number()
    .integer()
    .min(1)
    .max(PROGRAM_SEMESTERS)
    .required()
    .messages({
      'any.required': 'Choose the semester of every term',
      '*': `Semester must be a whole number from 1 to ${PROGRAM_SEMESTERS}`,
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

export const termsMessages = {
  'array.base': 'Terms must be a list',
  'array.max': `A plan has at most ${MAX_PLAN_TERMS} terms`,
};

// REQ-103: the student (a Student _id or a student ID such as 64-10001) and the terms chosen so far.
const createGraduationPlanSchema = Joi.object({
  studentId: Joi.string().trim().required().messages({
    'any.required': 'Choose the student to plan for',
    'string.base': 'Student must be a student ID such as 64-10001',
    'string.empty': 'Choose the student to plan for',
  }),
  terms: Joi.array()
    .items(termSchema)
    .max(MAX_PLAN_TERMS)
    .required()
    .messages({
      ...termsMessages,
      'any.required': 'Send the terms of the plan',
    }),
  // true when the advisor marked the failed course of the approved exit exam as covered
  coveredByExitExam: Joi.boolean().messages({
    'boolean.base': 'Covered by exit exam must be true or false',
  }),
});

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(createGraduationPlanSchema),
  controller.create,
); // REQ-103

export default router;
