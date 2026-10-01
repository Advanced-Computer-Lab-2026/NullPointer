import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createTermSchema,
  updateTermSchema,
  termIdSchema,
} from '../middleware/term.validation.js';
import { createTerm, updateTerm } from '../controllers/term.controller.js';

const router = Router();

router.post(
  '/',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(createTermSchema),
  createTerm,
);

router.patch(
  '/:termId',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(termIdSchema, 'params'),
  validate(updateTermSchema),
  updateTerm,
);

export default router;
