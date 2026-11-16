import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  reversalIdParams,
  reversalListQuery,
  reverseBody,
} from '../middleware/extraHoursReversal.validation.js';
import * as controller from '../controllers/extraHoursReversal.controller.js';

// Mounted automatically at /api/extra-hours-reversals (REQ-102, Coordinator and Administrator). Owner: Omar Ahmed.
const router = Router();

router.use(authenticate, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR));

router.get('/', validate(reversalListQuery, 'query'), controller.list);
router.get('/:id', validate(reversalIdParams, 'params'), controller.getOne);
router.post(
  '/:id/reverse',
  validate(reversalIdParams, 'params'),
  validate(reverseBody),
  controller.reverse,
);

export default router;
