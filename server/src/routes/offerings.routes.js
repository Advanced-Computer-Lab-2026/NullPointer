import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createOfferingSchema,
  listOfferingsQuerySchema,
  offeringIdParamsSchema,
  slotParamsSchema,
  publicationSchema,
} from '../middleware/offering.validation.js';
import {
  createOffering,
  deleteOffering,
  deleteSlot,
  getOffering,
  listOfferings,
  setPublication,
} from '../controllers/offering.controller.js';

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

// Delete a whole offering.
router.delete(
  '/:offeringId',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(offeringIdParamsSchema, 'params'),
  deleteOffering,
);

// Delete one slot of an offering.
router.delete(
  '/:offeringId/slots/:slotId',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(slotParamsSchema, 'params'),
  deleteSlot,
);

// publish or unpublish an offering.
router.patch(
  '/:offeringId/publication',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(offeringIdParamsSchema, 'params'),
  validate(publicationSchema),
  setPublication,
);

export default router;