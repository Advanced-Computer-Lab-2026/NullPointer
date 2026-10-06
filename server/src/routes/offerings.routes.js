import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { createOfferingSchema } from '../middleware/offering.validation.js';
import { createOffering } from '../controllers/offering.controller.js';

const router = Router();

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(createOfferingSchema),
  createOffering,
);

export default router;
