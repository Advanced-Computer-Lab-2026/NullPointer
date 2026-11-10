import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { ROLES } from '../config/constants.js';
import * as advisingStudentsController from '../controllers/advisingStudents.controller.js';

// Mounted automatically at /api/advising-students
const router = Router();

router.get(
  '/',
  authenticate,
  authorize(ROLES.ADVISOR),
  advisingStudentsController.getAllAdvisingStudents,
); // REQ-050

router.get('/search',
  authenticate,
  authorize(ROLES.ADVISOR),
  advisingStudentsController.searchAdvisingStudent
); // REQ-051

router.get('/filter',
  authenticate,
  authorize(ROLES.ADVISOR),
  advisingStudentsController.filterAdvisingStudents
); // REQ-052

router.get('/find',
  authenticate,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  advisingStudentsController.findAdvisingStudentByStudentId
); // REQ-059

router.get('/:id',
  authenticate,
  authorize(ROLES.ADVISOR),
  advisingStudentsController.getAdvisingStudentDetailsById
); // REQ-053

router.get('/:id/preferences',
  authenticate,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  advisingStudentsController.getAdvisingStudentPreferences
); // REQ-058


router.get('/:id/advising-summary',
authenticate, authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR), 
advisingStudentsController.getAdvisingStudentSummary

); // REQ-059


export default router;



