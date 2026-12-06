import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { ROLE_VALUES } from '../config/constants.js';
import { ask } from '../controllers/ask-wovn.controller.js';

const router = Router();
const body = Joi.object({ question: Joi.string().trim().min(1).max(1000).required() });

router.post('/', authenticate, authorize(...ROLE_VALUES), validate(body), ask);

export default router;
