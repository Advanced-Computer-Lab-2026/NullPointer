import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { listQuerySchema, requestIdParamsSchema } from '../middleware/myExtraHours.validation.js';
import * as myExtraHoursController from '../controllers/myExtraHours.controller.js';

// Mounted automatically at /api/my-extra-hours (REQ-088, 090-094, 097, advising students). Owner: Omar Ahmed.
const router = Router();

router.get(
  '/',
  authenticate,
  authorize(ROLES.ADVISING_STUDENT),
  validate(listQuerySchema, 'query'),
  myExtraHoursController.listMyRequests,
); // REQ-088

router.get(
  '/history',
  authenticate,
  authorize(ROLES.ADVISING_STUDENT),
  validate(listQuerySchema, 'query'),
  myExtraHoursController.listMyPaymentHistory,
); // REQ-097. Declared before '/:id', or Express would read "history" as a request id.

router.get(
  '/:id',
  authenticate,
  authorize(ROLES.ADVISING_STUDENT),
  validate(requestIdParamsSchema, 'params'),
  myExtraHoursController.getMyRequest,
); // REQ-088

export default router;
