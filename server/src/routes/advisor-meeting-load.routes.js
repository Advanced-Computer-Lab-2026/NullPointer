import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { advisorMeetingLoadQuerySchema } from '../middleware/advisorMeetingLoad.validation.js';
import * as controller from '../controllers/advisorMeetingLoad.controller.js';
import { ROLES } from '../config/constants.js';

// Advisor office hours: meeting load per advisor. Mounted automatically at /api/advisor-meeting-load.
const router = Router();

// Whether the Administrator sees it too is not decided with Omar yet: add the role here (and in the client area file).
const VIEWER_ROLES = [ROLES.COORDINATOR];

router.use(authenticate, authorize(...VIEWER_ROLES));

router.get('/', validate(advisorMeetingLoadQuerySchema, 'query'), controller.list);

export default router;
