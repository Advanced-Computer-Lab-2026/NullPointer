import { asyncHandler } from '../utils/asyncHandler.js';
import * as advisingStudentsService from '../services/advisingStudents.service.js';

export const getAllAdvisingStudents = asyncHandler(async (req, res) => {
  const students = await advisingStudentsService.getAllAdvisingStudents();
  res.json({ success: true, data: students });
});

export const assignOrReassignAdvisor = asyncHandler(async (req, res) => {
  const { studentId } = req.params;
  const { advisorId } = req.body;

  const updatedStudent = await advisingStudentsService.assignOrReassignAdvisor(studentId, advisorId);
  res.status(200).json({
    success: true,
    message: 'Advisor assigned/reassigned successfully.',
    data: updatedStudent
  });
});