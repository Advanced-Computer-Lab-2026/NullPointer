import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  approveBody,
  rejectBody,
  reversalIdParams,
  reversalListQuery,
} from '../middleware/extraHoursReversal.validation.js';
import * as controller from '../controllers/extraHoursReversal.controller.js';

// Mounted automatically at /api/extra-hours-reversals (REQ-102, Coordinator and Administrator): the students'
// requests to cancel paid or deferred extra hours, and their decision. Owner: Omar Ahmed.
const router = Router();

router.use(authenticate, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR));

router.get('/', validate(reversalListQuery, 'query'), controller.list);
router.get('/:id', validate(reversalIdParams, 'params'), controller.getOne);
router.post(
  '/:id/approve',
  validate(reversalIdParams, 'params'),
  validate(approveBody),
  controller.approve,
);
router.post(
  '/:id/reject',
  validate(reversalIdParams, 'params'),
  validate(rejectBody),
  controller.reject,
);

export default router;
