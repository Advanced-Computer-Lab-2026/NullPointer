import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { listSlotChangeRequestsQuerySchema } from '../middleware/slotChangeRequest.validation.js';
import {
  listSlotChangeReviewCourses,
  listSlotChangeReviews,
} from '../controllers/slotChangeReview.controller.js';

// Mounted automatically at /api/slot-change-reviews (REQ-043, advising request staff list).
const router = Router();

router.get(
  '/filter-options',
  authenticate,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  listSlotChangeReviewCourses,
);

router.get(
  '/',
  authenticate,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  validate(listSlotChangeRequestsQuerySchema, 'query'),
  listSlotChangeReviews,
);

export default router;
