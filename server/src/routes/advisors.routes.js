import { Router } from 'express';
import {
  getAdvisorDropdownData,
  assignAdvisor,
  removeAdvisor,
  removeAdvisorSystem,
  addAdvisorSystem,
  getMyAdvisor,
  lookupAdvisor,
} from '../controllers/advisor.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { ROLES } from '../config/constants.js';

const router = Router();

router.use(authenticate);

// CRITICAL: Static routes like /my-advisor and /dropdown-data MUST come before any parameterized routes (e.g., /:id)
router.get('/my-advisor', authorize(ROLES.ADVISING_STUDENT), getMyAdvisor);
router.get('/dropdown-data', authorize(ROLES.COORDINATOR), getAdvisorDropdownData);
router.get('/lookup', authorize(ROLES.COORDINATOR), lookupAdvisor);
router.post('/add-system', authorize(ROLES.COORDINATOR), addAdvisorSystem);
router.post('/assign', authorize(ROLES.COORDINATOR), assignAdvisor);
router.post('/remove', authorize(ROLES.COORDINATOR), removeAdvisor);
router.post('/remove-system', authorize(ROLES.COORDINATOR), removeAdvisorSystem);

export default router;
