import { asyncHandler } from '../utils/asyncHandler.js';
import * as advisingStudentsService from '../services/advisingStudents.service.js';

export const getAllAdvisingStudents = asyncHandler(async (req, res) => {
  const students = await advisingStudentsService.getAllAdvisingStudents();
  res.json({ success: true, data: students });
});


export const searchAdvisingStudent = asyncHandler(async (req, res) => {
  const { search } = req.query;
  const students = await advisingStudentsService.searchAdvisingStudent(search);
  res.json({ success: true, data: students });
});

export const filterAdvisingStudents = asyncHandler(async (req, res) => {
  const filters = req.query;
  const students = await advisingStudentsService.filterAdvisingStudents(filters);
  res.json({ success: true, data: students });
});

export const getAdvisingStudentDetailsById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const student = await advisingStudentsService.getAdvisingStudentDetailsById(id);
  res.json({ success: true, data: student });
});

export const getAdvisingStudentPreferences = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const preferences = await advisingStudentsService.getAdvisingStudentPreferences(id);
  res.json({ success: true, data: preferences });
});

export const getAdvisingStudentSummary = asyncHandler(async (req, res) => {
  const summary = await advisingStudentsService.getAdvisingStudentSummary(req.params.id);
  res.json({ success: true, data: summary });
});

export const findAdvisingStudentByStudentId = asyncHandler(async (req, res) => {
  const student = await advisingStudentsService.findAdvisingStudentByStudentId(req.query.studentId);
  res.json({ success: true, data: student });
});