import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { ROLE_VALUES } from '../config/constants.js';
import { ask, confirm } from '../controllers/ask-wovn.controller.js';

const router = Router();
const body = Joi.object({
  question: Joi.string().trim().min(1).max(1000).required(),
  history: Joi.array()
    .items(
      Joi.object({
        type: Joi.string().valid('user', 'assistant').required(),
        content: Joi.string().min(1).max(2000).required(),
      }).unknown(false),
    )
    .max(12)
    .default([]),
});
const confirmationBody = Joi.object({ token: Joi.string().trim().min(1).max(2000).required() });

router.post('/', authenticate, authorize(...ROLE_VALUES), validate(body), ask);
router.post(
  '/confirm',
  authenticate,
  authorize(...ROLE_VALUES),
  validate(confirmationBody),
  confirm,
);

export default router;
