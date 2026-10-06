import express from 'express';
import * as advisingStudentsController from '../controllers/advisingStudents.controller.js';

const router = express.Router();

router.get('/', advisingStudentsController.getAllAdvisingStudents);

router.patch(
  '/:studentId/assign-advisor',
  advisingStudentsController.assignOrReassignAdvisor
);

export default router;