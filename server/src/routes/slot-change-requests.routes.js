import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createSlotChangeRequestSchema,
  listSlotChangeRequestsQuerySchema,
  slotChangeRequestIdParamsSchema,
} from '../middleware/slotChangeRequest.validation.js';
import * as slotChangeRequestController from '../controllers/slotChangeRequest.controller.js';

// Mounted automatically at /api/slot-change-requests (REQ-040 to 042, advising students). Owner: Youssef Rafik.
// The staff side (REQ-043 to 048) has its own route file.
const router = Router();

router.use(authenticate, authorize(ROLES.ADVISING_STUDENT));

router.get('/options', slotChangeRequestController.getSlotChangeOptions); // REQ-040

router.get(
  '/',
  validate(listSlotChangeRequestsQuerySchema, 'query'),
  slotChangeRequestController.listMySlotChangeRequests,
); // REQ-041

router.post(
  '/',
  validate(createSlotChangeRequestSchema),
  slotChangeRequestController.createSlotChangeRequest,
); // REQ-040

router.post(
  '/:id/withdraw',
  validate(slotChangeRequestIdParamsSchema, 'params'),
  slotChangeRequestController.withdrawSlotChangeRequest,
); // REQ-042

export default router;
