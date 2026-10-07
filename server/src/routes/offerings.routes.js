import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createOfferingSchema,
  listOfferingsQuerySchema,
  offeringIdParamsSchema,
} from '../middleware/offering.validation.js';
import { createOffering, getOffering, listOfferings } from '../controllers/offering.controller.js';

const router = Router();

router.get(
  '/',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(listOfferingsQuerySchema, 'query'),
  listOfferings,
);

router.get(
  '/:offeringId',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(offeringIdParamsSchema, 'params'),
  getOffering,
);

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(createOfferingSchema),
  createOffering,
);

export default router;
