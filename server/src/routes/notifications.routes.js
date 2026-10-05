import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import * as notificationsController from '../controllers/notifications.controller.js';

// Mounted automatically at /api/notifications. All roles may use it, each only on their own notifications.
const router = Router();

const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
  unread: Joi.boolean().default(false),
});
const idParamsSchema = Joi.object({ id: Joi.string().hex().length(24).required() });

router.get('/', authenticate, validate(listQuerySchema, 'query'), notificationsController.list); // REQ-005
router.get('/unread-count', authenticate, notificationsController.unreadCount); // REQ-005
router.patch('/read-all', authenticate, notificationsController.markAllRead); // REQ-005 (before /:id/read)
router.patch(
  '/:id/read',
  authenticate,
  validate(idParamsSchema, 'params'),
  notificationsController.markRead,
); // REQ-005

export default router;
