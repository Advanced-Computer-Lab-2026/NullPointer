import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { ALTERNATING_WEEKS, MAJORS, ROLES } from '../config/constants.js';
import * as controller from '../controllers/scheduleTemplate.controller.js';

// Mounted automatically at /api/schedule-templates
const router = Router();

const objectId = (label) =>
  Joi.string()
    .hex()
    .length(24)
    .messages({
      'string.hex': `${label} is not a valid id`,
      'string.length': `${label} is not a valid id`,
      'string.empty': `${label} is required`,
      'any.required': `${label} is required`,
    });

const cohortFields = {
  term: objectId('Term').required(),
  major: Joi.string()
    .valid(...MAJORS)
    .required()
    .messages({
      'any.only': `Major must be one of ${MAJORS.join(', ')}`,
      'any.required': 'Major is required',
    }),
  semester: Joi.number().integer().min(1).max(12).required().messages({
    'number.base': 'Semester must be a number',
    'number.min': 'Semester must be between 1 and 12',
    'number.max': 'Semester must be between 1 and 12',
    'any.required': 'Semester is required',
  }),
};

const optionsQuery = Joi.object(cohortFields);

const listQuery = Joi.object({ term: objectId('Term') });

// The Coordinator's picks, shared by create (REQ-028) and update (REQ-029).
const pickFields = {
  publish: Joi.boolean().default(false),
  courses: Joi.array()
    .min(1)
    .items(
      Joi.object({
        offering: objectId('Offering').required(),
        slots: Joi.array()
          .min(1)
          .items(
            Joi.object({
              slotId: objectId('Slot').required(),
              week: Joi.string()
                .valid(...ALTERNATING_WEEKS)
                .allow(null)
                .messages({ 'any.only': 'Week must be A or B' }),
            }),
          )
          .required()
          .messages({ 'array.min': 'Every listed course needs at least one slot' }),
      }),
    )
    .required()
    .messages({
      'array.min': 'Pick slots for at least one course',
      'any.required': 'Courses are required',
    }),
};

const createBody = Joi.object({
  ...cohortFields,
  groupNumber: Joi.number().integer().min(1).required().messages({
    'number.base': 'Group number must be a number',
    'number.min': 'Group number must be 1 or more',
    'any.required': 'Group number is required',
  }),
  ...pickFields,
});

// Term, major, semester and group number are fixed after creation; stripUnknown drops them if sent.
const updateBody = Joi.object(pickFields);

const templateParams = Joi.object({ id: objectId('Template').required() });

const coordinatorOnly = [authenticate, authorize(ROLES.COORDINATOR)];

router.get('/terms', ...coordinatorOnly, controller.listTerms); // REQ-028
router.get('/options', ...coordinatorOnly, validate(optionsQuery, 'query'), controller.getOptions); // REQ-028
router.get('/', ...coordinatorOnly, validate(listQuery, 'query'), controller.listTemplates); // REQ-028
router.post('/', ...coordinatorOnly, validate(createBody), controller.createTemplate); // REQ-028
// Declared after /terms and /options so those paths are not read as an id.
router.get('/:id', ...coordinatorOnly, validate(templateParams, 'params'), controller.getTemplate); // REQ-029
router.patch(
  '/:id',
  ...coordinatorOnly,
  validate(templateParams, 'params'),
  validate(updateBody),
  controller.updateTemplate,
); // REQ-029

export default router;
