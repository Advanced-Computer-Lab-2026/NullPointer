import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import * as controller from '../controllers/myGraduationPlan.controller.js';

const router = Router();

// REQ-114: an advising student sees their own accepted graduation plan.
router.get('/', authenticate, authorize(ROLES.ADVISING_STUDENT), controller.getMine);

export default router;
