import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { listQuerySchema } from '../middleware/myExtraHours.validation.js';
import * as myExtraHoursController from '../controllers/myExtraHours.controller.js';

// Mounted automatically at /api/my-extra-hours (REQ-090-094, 097, advising students). Owner: Omar Ahmed.
const router = Router();

router.get(
  '/history',
  authenticate,
  authorize(ROLES.ADVISING_STUDENT),
  validate(listQuerySchema, 'query'),
  myExtraHoursController.listMyPaymentHistory,
); // REQ-097

export default router;
