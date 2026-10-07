import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { swapDestinationsQuerySchema } from '../middleware/swapDestination.validation.js';
import * as swapDestinationController from '../controllers/swapDestination.controller.js';

// Mounted automatically at /api/swap-destinations (REQ-034, normal students, view only).
const router = Router();

router.get(
  '/terms',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  swapDestinationController.listMyScheduleTerms,
);

router.get(
  '/',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  validate(swapDestinationsQuerySchema, 'query'),
  swapDestinationController.getSwapDestinations,
);

export default router;
