import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Joi from 'joi';
import { env } from '../config/env.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/authenticate.js';
import * as controller from '../controllers/auth.controller.js';

console.log('>>> AUTH ROUTES FILE LOADED SUCCESSFULLY');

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

const forgotPasswordSchema = Joi.object({
  email: Joi.string().trim().email().required().messages({
    'string.empty': 'Email is required',
    'string.email': 'Invalid email format',
    'any.required': 'Email is required',
  }),
});

const resetPasswordSchema = Joi.object({
  email: Joi.string().trim().email().required().messages({
    'string.empty': 'Email is required',
    'string.email': 'Invalid email format',
    'any.required': 'Email is required',
  }),
  otp: Joi.string().length(6).pattern(/^\d+$/).required().messages({
    'string.empty': 'OTP is required',
    'string.length': 'OTP must be 6 digits',
    'string.pattern.base': 'OTP must be numeric',
    'any.required': 'OTP is required',
  }),
  newPassword: Joi.string().min(6).required().messages({
    'string.empty': 'New password is required',
    'string.min': 'Password must be at least 6 characters',
    'any.required': 'New password is required',
  }),
});

router.post('/login', loginLimiter, validate(loginSchema), (req, res, next) => {
  console.log('>>> /api/auth/login ROUTE HIT BY REQUEST');
  return controller.login(req, res, next);
});

router.get('/me', authenticate, controller.me);
router.post('/forgot-password', validate(forgotPasswordSchema), controller.requestPasswordReset);
router.post('/reset-password', validate(resetPasswordSchema), controller.resetPassword);
router.post('/logout', authenticate, controller.logout); // REQ-003

export default router;