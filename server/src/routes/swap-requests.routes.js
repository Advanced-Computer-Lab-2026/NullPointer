import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createSwapRequestSchema,
  currentSwapRequestQuerySchema,
  eligibleSwapRequestsQuerySchema,
  mySwapRequestsQuerySchema,
  swapRequestIdParamsSchema,
} from '../middleware/swapRequest.validation.js';
import * as swapRequestController from '../controllers/swapRequest.controller.js';

// Mounted automatically at /api/swap-requests (REQ-035 to 039, normal students). Owner: Youssef Rafik.
const router = Router();

router.post(
  '/:id/withdraw',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  validate(swapRequestIdParamsSchema, 'params'),
  swapRequestController.withdrawSwapRequest,
); // REQ-039

router.get(
  '/current',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  validate(currentSwapRequestQuerySchema, 'query'),
  swapRequestController.getCurrentSwapRequest,
); // REQ-035

router.get(
  '/eligible',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  validate(eligibleSwapRequestsQuerySchema, 'query'),
  swapRequestController.listEligibleSwapRequests,
); // REQ-036

router.post(
  '/',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  validate(createSwapRequestSchema),
  swapRequestController.createSwapRequest,
); // REQ-035

router.get(
  '/',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  validate(mySwapRequestsQuerySchema, 'query'),
  swapRequestController.listMySwapRequests,
); // REQ-038

router.post(
  '/:id/complete',
  authenticate,
  authorize(ROLES.NORMAL_STUDENT),
  validate(swapRequestIdParamsSchema, 'params'),
  swapRequestController.completeSwapRequest,
); // REQ-037

export default router;
