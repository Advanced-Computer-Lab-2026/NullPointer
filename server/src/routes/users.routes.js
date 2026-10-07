import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { ROLES, ROLE_VALUES } from '../config/constants.js';
import * as usersController from '../controllers/users.controller.js';

// Mounted automatically at /api/users. Administrator only.
const router = Router();

const listQuerySchema = Joi.object({
  search: Joi.string().trim().allow('').max(100),
  role: Joi.string().valid(...ROLE_VALUES),
  status: Joi.string().valid('active', 'inactive'),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
});
const idParamsSchema = Joi.object({ id: Joi.string().hex().length(24).required() });
const statusBodySchema = Joi.object({ isActive: Joi.boolean().required() });

router.get(
  '/',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(listQuerySchema, 'query'),
  usersController.list,
); // REQ-010
router.patch(
  '/:id/status',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  validate(idParamsSchema, 'params'),
  validate(statusBodySchema),
  usersController.setStatus,
); // REQ-010

export default router;
