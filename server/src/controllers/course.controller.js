import { asyncHandler } from '../utils/asyncHandler.js';
import * as courseService from '../services/course.service.js';
import * as courseImportService from '../services/courseImport.service.js';

// REQ-18
export const create = asyncHandler(async (req, res) => {
  const course = await courseService.createCourse(req.body);
  res.status(201).json({ success: true, data: course });
});

// REQ-19
export const list = asyncHandler(async (req, res) => {
  const { courses, meta } = await courseService.listCourses(req.query);
  res.json({ success: true, data: courses, meta });
});

export const getOne = asyncHandler(async (req, res) => {
  const course = await courseService.getCourseById(req.params.id);
  res.json({ success: true, data: course });
});

// REQ-20
export const update = asyncHandler(async (req, res) => {
  const course = await courseService.updateCourse(req.params.id, req.body);
  res.json({ success: true, data: course });
});

// REQ-21
export const remove = asyncHandler(async (req, res) => {
  const result = await courseService.deleteCourse(req.params.id);
  res.json({ success: true, data: result });
});

// REQ-128
export const importCsv = asyncHandler(async (req, res) => {
  const result = await courseImportService.importCourses(req.file);
  res.json({ success: true, data: result });
});
