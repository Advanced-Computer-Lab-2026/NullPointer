import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Joi from 'joi';
import { env } from '../config/env.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/authenticate.js';
import * as controller from '../controllers/auth.controller.js';

// Mounted automatically at /api/auth
const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.isTest,
  message: { success: false, message: 'Too many login attempts, please try again later' },
});

const loginSchema = Joi.object({
  email: Joi.string().trim().required().messages({
    'string.empty': 'Email is required',
    'any.required': 'Email is required',
  }),
  password: Joi.string().required().messages({
    'string.empty': 'Password is required',
    'any.required': 'Password is required',
  }),
});

router.post('/login', loginLimiter, validate(loginSchema), controller.login); // REQ-001
router.get('/me', authenticate, controller.me);
router.post('/logout', authenticate, controller.logout); // REQ-003

export default router;
