import express from 'express';
import { getAssignedAdvisor } from '../controllers/advisor.controller.js';
import { authenticate } from '../middleware/authenticate.js';

const router = express.Router();

// Remove the strict authorize('student') middleware if the role string varies, 
// or ensure authenticate handles it. Here, authentication alone is enough since the endpoint is specifically /my-advisor.
router.get('/my-advisor', authenticate, getAssignedAdvisor);

export default router;