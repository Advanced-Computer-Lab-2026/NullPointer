import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { providerParamsSchema, connectBodySchema } from '../middleware/calendar.validation.js';
import * as calendarController from '../controllers/calendar.controller.js';

// Mounted automatically at /api/calendar (REQ-116, Normal and Advising Students). Owner: Khalid.
const router = Router();

router.use(authenticate, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT));

router.get('/', calendarController.getStatus);
router.get('/:provider/auth-url', validate(providerParamsSchema, 'params'), calendarController.getAuthUrl);
router.post(
  '/:provider/connect',
  validate(providerParamsSchema, 'params'),
  validate(connectBodySchema),
  calendarController.connect,
);
router.post('/:provider/sync', validate(providerParamsSchema, 'params'), calendarController.sync);
router.delete('/:provider', validate(providerParamsSchema, 'params'), calendarController.disconnect);

export default router;
