import { Router } from 'express';
import Joi from 'joi';
import { ROLES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { remove } from '../controllers/graduationPlanDelete.controller.js';

// Mounted automatically at /api/graduation-plan-deletes (REQ-105: delete a draft plan). Owner: Zeiad.
const router = Router();

const planIdParams = Joi.object({
  id: Joi.string()
    .pattern(/^[a-f\d]{24}$/i)
    .required()
    .messages({ '*': 'Graduation plan is not a valid id' }),
});

router.delete(
  '/:id',
  authenticate,
  authorize(ROLES.ADVISOR),
  validate(planIdParams, 'params'),
  remove,
); // REQ-105

export default router;
