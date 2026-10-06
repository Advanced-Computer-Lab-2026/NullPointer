import express from 'express';
import { getAssignedAdvisor, addAdvisor, removeAdvisor, getActiveAdvisors } from '../controllers/advisor.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import Joi from 'joi';

const router = express.Router();

const addAdvisorSchema = Joi.object({
  email: Joi.string().email().required()
});

const removeAdvisorSchema = Joi.object({
  email: Joi.string().email().required()
});

// GET active advisors directly without auth barrier for selection dropdown
router.get('/', getActiveAdvisors);

router.get('/my-advisor', authenticate, authorize(ROLES.ADVISING_STUDENT), getAssignedAdvisor);

router.post(
  '/',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(addAdvisorSchema),
  addAdvisor
);

router.patch(
  '/remove',
  authenticate,
  authorize(ROLES.COORDINATOR),
  validate(removeAdvisorSchema),
  removeAdvisor
);

export default router;