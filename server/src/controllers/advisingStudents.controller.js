import { asyncHandler } from '../utils/asyncHandler.js';
import * as advisingStudentsService from '../services/advisingStudents.service.js';

export const getAllAdvisingStudents = asyncHandler(async (req, res) => {
  const students = await advisingStudentsService.getAllAdvisingStudents();
  res.json({ success: true, data: students });
});
