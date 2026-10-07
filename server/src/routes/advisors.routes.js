import { Router } from 'express';
import { 
  getAdvisorDropdownData, 
  assignAdvisor, 
  removeAdvisor,
  removeAdvisorSystem,
  addAdvisorSystem,
  getMyAdvisor
} from '../controllers/advisor.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';

const router = Router();

router.use(authenticate);

// CRITICAL: Static routes like /my-advisor and /dropdown-data MUST come before any parameterized routes (e.g., /:id)
router.get('/my-advisor', authorize('advising_student', 'advising-student'), getMyAdvisor);
router.get('/dropdown-data', getAdvisorDropdownData);
router.post('/add-system', addAdvisorSystem);
router.post('/assign', assignAdvisor);
router.post('/remove', removeAdvisor);
router.post('/remove-system', removeAdvisorSystem);

export default router;