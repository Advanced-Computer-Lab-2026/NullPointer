import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/bachelorProject.controller.js';
import { ROLES, STUDENT_ID_REGEX, TERM_SEASONS } from '../config/constants.js';

// Mounted automatically at /api/bachelor-projects (REQ-060). Owner: Abdulrahman Mohamed.
const router = Router();

const objectId = Joi.string()
  .hex()
  .length(24)
  .messages({ 'string.hex': 'courseId must be a valid id', 'string.length': 'courseId must be a valid id' });

const studentIdRule = Joi.string()
  .pattern(STUDENT_ID_REGEX)
  .required()
  .messages({
    'string.pattern.base': 'Student ID must look like 64-12345',
    'any.required': 'Student ID is required',
  });

const BACHELOR_PROJECT_SEASONS = TERM_SEASONS.filter(
  (season) => season !== 'Summer',
);
const season = Joi.string()
  .valid(...BACHELOR_PROJECT_SEASONS)
  .messages({ 'any.only': 'Choose Winter or Spring' }); // Summer is refused by the service

const studentParams = Joi.object({ studentId: studentIdRule });
const seasonQuery = Joi.object({ season });
const createBody = Joi.object({
  studentId: studentIdRule,
  season: season.required().messages({ 'any.required': 'Choose Winter or Spring' }),
  courseIds: Joi.array().items(objectId).max(4).unique().default([]),
});

router.get(
  '/:studentId',
  authenticate,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  validate(studentParams, 'params'),
  validate(seasonQuery, 'query'),
  controller.getOne,
);
router.post('/', authenticate, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), validate(createBody), controller.create);

export default router;