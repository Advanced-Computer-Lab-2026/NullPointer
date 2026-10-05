import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import * as profileController from '../controllers/profile.controller.js';

// Mounted automatically at /api/profile
const router = Router();

router.get('/', authenticate, profileController.getMine); // REQ-004

export default router;
