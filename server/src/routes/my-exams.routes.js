import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/myExams.controller.js';
import { STUDENT_ROLES } from '../config/constants.js';

// A student's own final exams (Sprint 3). Mounted automatically at /api/my-exams. Owner: Omar Elhousseiny.
const router = Router();

const query = Joi.object({
  term: Joi.string().hex().length(24).messages({ 'string.hex': 'Invalid term id', 'string.length': 'Invalid term id' }),
}).prefs({ stripUnknown: false });

router.get('/', authenticate, authorize(...STUDENT_ROLES), validate(query, 'query'), controller.list);

export default router;
