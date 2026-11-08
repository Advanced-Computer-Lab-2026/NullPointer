import { Router } from 'express';
import Joi from 'joi';
import {
  ROLES,
  COURSE_TYPES,
  SEASONS,
  MAJORSCODE,
  COURSE_CODE_REGEX,
} from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/course.controller.js';
import { uploadCourseCsv } from '../middleware/courseimport.js';
import { codeKey } from '../utils/courseCode.js';
import { courseHoursEqualCredits } from '../utils/courseHours.js';

// Mounted automatically at /api/courses. Administrator only.
const router = Router();
router.use(authenticate, authorize(ROLES.ADMINISTRATOR));

const hours = Joi.number().min(0).required();

const code = Joi.string().trim().pattern(COURSE_CODE_REGEX).messages({
  'string.pattern.base': 'Course code must look like "CSEN 102" (letters, one space, 3-4 digits)',
});

const semesterEntry = Joi.object({
  major: Joi.string()
    .valid(...MAJORSCODE)
    .required(),
  semester: Joi.number().integer().min(1).max(10).required(),
});

const createCourseSchema = Joi.object({
  code: code.required(),
  name: Joi.string().trim().required(),
  creditHours: Joi.number().min(1).required(),
  lectureHours: hours,
  tutorialHours: hours,
  labHours: hours,
  type: Joi.string()
    .valid(...COURSE_TYPES)
    .required(),
  majors: Joi.array()
    .items(Joi.string().valid(...MAJORSCODE))
    .unique()
    .min(1)
    .required(),
  recommendedSemesters: Joi.array()
    .items(semesterEntry)
    .unique('major') // one semester per major
    .min(1) // every course needs at least one recommended semester, whatever its type
    .required(),
  offeringSeasons: Joi.array()
    .items(Joi.string().valid(...SEASONS))
    .unique()
    .min(1)
    .required(),
  prerequisites: Joi.array().items(code).unique().default([]),
}).custom((value, helpers) => {
  // Fields that failed their own rule may be missing here, so default them to empty lists instead of crashing.
  const { majors = [], recommendedSemesters = [], prerequisites = [] } = value;
  if (recommendedSemesters.some((s) => !majors.includes(s.major))) {
    return helpers.message('Each recommended semester must use one of the selected majors');
  }
  // One recommended semester per selected major: a major without an entry is not allowed.
  if (majors.some((m) => !recommendedSemesters.some((s) => s.major === m))) {
    return helpers.message('Every selected major needs a recommended semester');
  }
  if (prerequisites.some((prerequisite) => codeKey(prerequisite) === codeKey(value.code))) {
    return helpers.message('A course cannot be its own prerequisite');
  }
  if (!courseHoursEqualCredits(value)) {
    return helpers.message('Lecture, tutorial and lab hours must add up to credit hours');
  }
  return value;
});

// REQ-20: every field is optional, but at least one must be sent. No defaults here: a default would overwrite saved values.
const updateCourseSchema = Joi.object({
  code, // same format rule as on create; the service checks that no other course has it
  name: Joi.string().trim(),
  creditHours: Joi.number().min(1),
  lectureHours: Joi.number().min(0),
  tutorialHours: Joi.number().min(0),
  labHours: Joi.number().min(0),
  type: Joi.string().valid(...COURSE_TYPES),
  majors: Joi.array()
    .items(Joi.string().valid(...MAJORSCODE))
    .unique()
    .min(1),
  recommendedSemesters: Joi.array().items(semesterEntry).unique('major').min(1), // an empty list is never accepted
  offeringSeasons: Joi.array()
    .items(Joi.string().valid(...SEASONS))
    .unique()
    .min(1),
  prerequisites: Joi.array().items(code).unique(),
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

router.post('/import', uploadCourseCsv, controller.importCsv); // REQ-128 (multipart/form-data, field "file")
router.patch('/:id', validate(updateCourseSchema), controller.update);
router.get('/', controller.list); // REQ-19
router.get('/:id', controller.getOne); // REQ-19 (any fixed GET path must be declared above this line)
router.post('/', validate(createCourseSchema), controller.create);
router.delete('/:id', controller.remove); // REQ-21 (no body, so no Joi schema)

export default router;
