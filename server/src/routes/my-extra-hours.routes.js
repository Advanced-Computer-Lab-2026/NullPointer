import { Router } from 'express';
import Joi from 'joi';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  cancellationSchema,
  chooseOptionSchema,
  confirmCardSchema,
  listQuerySchema,
  recordIdParams,
  requestIdParams,
} from '../middleware/myExtraHours.validation.js';
import * as myExtraHoursController from '../controllers/myExtraHours.controller.js';

// Mounted automatically at /api/my-extra-hours (REQ-090-094, 097, advising students). Owner: Omar Ahmed.
const router = Router();

router.use(authenticate, authorize(ROLES.ADVISING_STUDENT));

router.get(
  '/history',
  validate(listQuerySchema, 'query'),
  myExtraHoursController.listMyPaymentHistory,
); // REQ-097

router.get(
  '/records/:id',
  validate(recordIdParams, 'params'),
  myExtraHoursController.getMyRecordDocument,
); // REQ-094

router.get(
  '/records/:id/pdf',
  validate(recordIdParams, 'params'),
  myExtraHoursController.downloadMyRecordPdf,
); // REQ-094

router.get(
  '/requests',
  validate(listQuerySchema, 'query'),
  myExtraHoursController.listMyApprovedRequests,
); // REQ-090

router.get(
  '/requests/:id',
  validate(requestIdParams, 'params'),
  myExtraHoursController.getMySettlement,
); // REQ-090, 092

router.put(
  '/requests/:id/option',
  validate(requestIdParams, 'params'),
  validate(chooseOptionSchema),
  myExtraHoursController.chooseOption,
); // REQ-090

router.post(
  '/requests/:id/defer',
  validate(requestIdParams, 'params'),
  validate(Joi.object({})),
  myExtraHoursController.confirmDeferral,
); // REQ-092

router.post(
  '/requests/:id/pay/wallet',
  validate(requestIdParams, 'params'),
  validate(Joi.object({})),
  myExtraHoursController.payWithWallet,
); // REQ-091

router.post(
  '/requests/:id/pay/card',
  validate(requestIdParams, 'params'),
  validate(Joi.object({})),
  myExtraHoursController.startCardPayment,
); // REQ-091

router.post(
  '/requests/:id/pay/card/confirm',
  validate(requestIdParams, 'params'),
  validate(confirmCardSchema),
  myExtraHoursController.confirmCardPayment,
); // REQ-091

router.post(
  '/requests/:id/pay/card/cancel',
  validate(requestIdParams, 'params'),
  validate(confirmCardSchema),
  myExtraHoursController.recordUnfinishedCardPayment,
); // REQ-093

router.post(
  '/requests/:id/cancellation',
  validate(requestIdParams, 'params'),
  validate(cancellationSchema),
  myExtraHoursController.requestCancellation,
); // REQ-102

router.post(
  '/requests/:id/cancellation/withdraw',
  validate(requestIdParams, 'params'),
  validate(Joi.object({})),
  myExtraHoursController.withdrawCancellation,
); // REQ-102

export default router;
