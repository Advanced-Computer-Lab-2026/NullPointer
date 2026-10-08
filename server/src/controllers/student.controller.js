import { asyncHandler } from '../utils/asyncHandler.js';
import * as studentService from '../services/student.service.js';

// REQ-006
export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await studentService.listStudents(req.query);
  res.json({ success: true, data: items, meta });
});

// REQ-009
export const getById = asyncHandler(async (req, res) => {
  const student = await studentService.getStudentDetails(req.params.id);
  res.json({ success: true, data: student });
});
