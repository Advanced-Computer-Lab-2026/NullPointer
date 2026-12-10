import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/examSchedule.controller.js';
import { ROLES } from '../config/constants.js';
import {
  DEFAULT_EXAM_PERIODS,
  DEFAULT_EXCLUDED_WEEKDAYS,
  EXAM_CONFLICT_TYPE_VALUES,
  EXAM_PERIOD_LIMITS,
  EXAM_ROOM_CAPACITY_MAX,
  EXAM_ROOM_NAME_MAX,
  EXAM_TIME_REGEX,
  EXAM_WEEKDAYS,
  MAX_EXAM_WINDOW_DAYS,
  MAX_EXAM_ROOMS,
  MAX_EXCLUDED_DATES,
} from '../config/examSchedule.js';
import { daysBetween } from '../services/examTimetable/examWindow.js';

// Final exam schedule (Sprint 3). Mounted automatically at /api/exam-schedules. Owner: Omar Elhousseiny.
// The Administrator and the Coordinator set the exam period and rooms and generate; the Coordinator moves, publishes
// and unpublishes; both can read.
const router = Router();

const objectId = (label) =>
  Joi.string()
    .hex()
    .length(24)
    .messages({ 'string.hex': `Invalid ${label} id`, 'string.length': `Invalid ${label} id`, 'any.required': `${label} is required` });

// A calendar day: "2027-01-10" (an ISO date-time is accepted; its UTC day is used).
const day = (label) =>
  Joi.date()
    .iso()
    .messages({ 'date.base': `${label} must be a valid date`, 'date.format': `${label} must be a date like 2027-01-10`, 'any.required': `${label} is required` });

// A weekday name (any case) or a JavaScript day number, 0 = Sunday ... 6 = Saturday.
const weekday = Joi.alternatives()
  .try(Joi.string().trim().valid(...EXAM_WEEKDAYS).insensitive(), Joi.number().integer().min(0).max(6))
  .messages({ 'alternatives.match': 'Days off must be weekday names like Friday' });

const time = (label) =>
  Joi.string()
    .pattern(EXAM_TIME_REGEX)
    .required()
    .messages({ 'string.pattern.base': `${label} must be a time like 09:00`, 'any.required': `${label} is required`, 'string.empty': `${label} is required` });

// Each period ends after it starts, and the periods are in order without overlapping.
function orderedPeriods(periods, helpers) {
  for (let i = 0; i < periods.length; i += 1) {
    if (periods[i].endTime <= periods[i].startTime) return helpers.message(`Period ${i + 1} must end after it starts`);
    if (i > 0 && periods[i].startTime < periods[i - 1].endTime) {
      return helpers.message(`Period ${i + 1} must start after period ${i} ends`);
    }
  }
  return periods;
}

function windowLength(endDate, helpers) {
  const { startDate } = helpers.state.ancestors[0];
  if (startDate && daysBetween(startDate, endDate) + 1 > MAX_EXAM_WINDOW_DAYS) {
    return helpers.message(`The exam window can be at most ${MAX_EXAM_WINDOW_DAYS} days long`);
  }
  return endDate;
}

const generateBody = Joi.object({
  term: objectId('term').required(),
  startDate: day('Start date').required(),
  endDate: day('End date')
    .required()
    .min(Joi.ref('startDate'))
    .custom(windowLength)
    .messages({ 'date.min': 'End date must be on or after the start date' }),
  excludedWeekdays: Joi.array().items(weekday).max(7).default([...DEFAULT_EXCLUDED_WEEKDAYS]),
  excludedDates: Joi.array()
    .items(day('Each extra day off'))
    .max(MAX_EXCLUDED_DATES)
    .default([])
    .messages({ 'array.max': `At most ${MAX_EXCLUDED_DATES} extra days off` }),
  periods: Joi.array()
    .items(Joi.object({ startTime: time('Start time'), endTime: time('End time') }))
    .min(EXAM_PERIOD_LIMITS.min)
    .max(EXAM_PERIOD_LIMITS.max)
    .custom(orderedPeriods)
    .default(DEFAULT_EXAM_PERIODS.map((p) => ({ ...p })))
    .messages({
      'array.min': `Add at least ${EXAM_PERIOD_LIMITS.min} exam period`,
      'array.max': `An exam day can have at most ${EXAM_PERIOD_LIMITS.max} periods`,
    }),
  seatsPerPeriod: Joi.number()
    .integer()
    .min(1)
    .allow(null)
    .default(null)
    .messages({ 'number.base': 'Seats per period must be a whole number', 'number.integer': 'Seats per period must be a whole number', 'number.min': 'Seats per period must be at least 1' }),
  // Exam rooms. When given, the seats of a period are their total capacity and each exam gets rooms.
  rooms: Joi.array()
    .items(
      Joi.object({
        name: Joi.string().trim().max(EXAM_ROOM_NAME_MAX).required().messages({
          'string.empty': 'Each room needs a name',
          'any.required': 'Each room needs a name',
          'string.max': `A room name has at most ${EXAM_ROOM_NAME_MAX} characters`,
        }),
        capacity: Joi.number().integer().min(1).max(EXAM_ROOM_CAPACITY_MAX).required().messages({
          'number.base': 'Room capacity must be a whole number',
          'number.integer': 'Room capacity must be a whole number',
          'number.min': 'Room capacity must be at least 1',
          'number.max': `Room capacity can be at most ${EXAM_ROOM_CAPACITY_MAX}`,
          'any.required': 'Each room needs a capacity',
        }),
      }),
    )
    .max(MAX_EXAM_ROOMS)
    .unique((a, b) => a.name.toLowerCase() === b.name.toLowerCase())
    .default([])
    .messages({
      'array.max': `At most ${MAX_EXAM_ROOMS} rooms`,
      'array.unique': 'Each room can be listed once',
    }),
  // Optional: the same seed and data give the same timetable. Without it a new one is picked.
  seed: Joi.number().integer().min(0).max(2 ** 31 - 2),
});

const moveBody = Joi.object({
  date: day('Date').required(),
  period: Joi.number()
    .integer()
    .min(0)
    .max(EXAM_PERIOD_LIMITS.max - 1)
    .required()
    .messages({ 'number.base': 'Pick a period', 'number.min': 'Pick a valid period', 'number.max': 'Pick a valid period', 'any.required': 'Pick a period' }),
  locked: Joi.boolean(),
});

const publishBody = Joi.object({ acceptClashes: Joi.boolean().default(false) });

const termQuery = Joi.object({ term: objectId('term') }).prefs({ stripUnknown: false });
const idParams = Joi.object({ id: objectId('exam timetable').required() }).prefs({ stripUnknown: false });
const examParams = Joi.object({
  id: objectId('exam timetable').required(),
  examId: objectId('exam').required(),
}).prefs({ stripUnknown: false });
const conflictsQuery = Joi.object({
  type: Joi.string()
    .valid(...EXAM_CONFLICT_TYPE_VALUES)
    .default(EXAM_CONFLICT_TYPE_VALUES[0])
    .messages({ 'any.only': `Type must be one of ${EXAM_CONFLICT_TYPE_VALUES.join(', ')}` }),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
}).prefs({ stripUnknown: false });
// No type: every kind of conflict in one file.
const conflictsExportQuery = Joi.object({
  type: Joi.string()
    .valid(...EXAM_CONFLICT_TYPE_VALUES)
    .messages({ 'any.only': `Type must be one of ${EXAM_CONFLICT_TYPE_VALUES.join(', ')}` }),
}).prefs({ stripUnknown: false });

router.use(authenticate);

const READERS = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR];
const WRITER = ROLES.COORDINATOR;
const SETTERS = [ROLES.ADMINISTRATOR, ROLES.COORDINATOR]; // set the exam period and rooms, and generate

router.get('/', authorize(...READERS), validate(termQuery, 'query'), controller.get);
router.get('/terms', authorize(...READERS), controller.terms);
router.post('/generate', authorize(...SETTERS), validate(generateBody), controller.generate);
router.patch('/:id/exams/:examId', authorize(WRITER), validate(examParams, 'params'), validate(moveBody), controller.moveExam);
router.post('/:id/publish', authorize(WRITER), validate(idParams, 'params'), validate(publishBody), controller.publish);
router.post('/:id/unpublish', authorize(WRITER), validate(idParams, 'params'), controller.unpublish);
router.get('/:id/conflicts', authorize(...READERS), validate(idParams, 'params'), validate(conflictsQuery, 'query'), controller.conflicts);
router.get(
  '/:id/conflicts/export',
  authorize(...READERS),
  validate(idParams, 'params'),
  validate(conflictsExportQuery, 'query'),
  controller.exportConflictsCsv,
);
router.get('/:id/export', authorize(...READERS), validate(idParams, 'params'), controller.exportCsv);

export default router;
