import express from 'express';
import { getAssignedAdvisor, addAdvisor } from '../controllers/advisor.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js'; // Adjust path if needed

const router = express.Router();

// Route for students to view their assigned advisor (REQ-015)
router.get('/my-advisor', authenticate, getAssignedAdvisor);

// Route for coordinators to add an advisor (REQ-011)
router.post('/add', authenticate, authorize('coordinator'), addAdvisor);

export default router;