import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { listStudentsQuery, studentIdParams } from '../middleware/student.validation.js';
import * as studentController from '../controllers/student.controller.js';

// Mounted automatically at /api/students. Coordinator and Administrator.
const router = Router();

router.get(
  '/',
  authenticate,
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  validate(listStudentsQuery, 'query'),
  studentController.list,
); // REQ-006, REQ-007, REQ-008

router.get(
  '/:id',
  authenticate,
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  validate(studentIdParams, 'params'),
  studentController.getById,
); // REQ-009

export default router;
