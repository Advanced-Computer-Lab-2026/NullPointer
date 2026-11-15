import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { duplicateOfferingsSchema } from '../middleware/offeringDuplication.validation.js';
import { duplicate } from '../controllers/offeringDuplication.controller.js';

const router = Router();

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(duplicateOfferingsSchema),
  duplicate,
);

export default router;
