import Joi from 'joi';
import multer from 'multer';
import { COURSE_TYPES, SEASONS, MAJORSCODE, COURSE_CODE_REGEX } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';
import { courseHoursEqualCredits } from '../utils/courseHours.js';

// REQ-128: the CSV import. This file holds the upload middleware and a copy of the create rules (the same ones as in
// courses.routes.js), so the import service can validate every CSV row exactly like a course created by hand.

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

export const createCourseSchema = Joi.object({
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

// The CSV is read from memory (never saved to disk): one file, with no limit on its size. Any file name is fine as
// long as it ends in .csv. The mimetype is not checked because Excel sends application/vnd.ms-excel.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1 },
  fileFilter: (_req, file, cb) => {
    if (/\.csv$/i.test(file.originalname)) return cb(null, true);
    return cb(ApiError.badRequest('Only .csv files can be imported'));
  },
});

// Multipart field "file". Every upload problem (wrong type, wrong field name) is a clear 400, never a 500.
export const uploadCourseCsv = (req, res, next) => {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const message =
        error.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Send the CSV in the form field named "file", and only one file'
          : error.message;
      return next(ApiError.badRequest(message));
    }
    return next(error);
  });
};
