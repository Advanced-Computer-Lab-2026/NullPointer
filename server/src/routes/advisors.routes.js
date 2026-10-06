import express from 'express';
import { getAssignedAdvisor } from '../controllers/advisor.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { ROLES } from '../config/constants.js';

const router = express.Router();

router.get('/my-advisor', authenticate, authorize(ROLES.ADVISING_STUDENT), getAssignedAdvisor);

export default router;
