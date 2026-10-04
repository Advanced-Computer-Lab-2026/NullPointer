import { asyncHandler } from '../utils/asyncHandler.js';
import * as courseService from '../services/course.service.js';

// REQ-18
export const create = asyncHandler(async (req, res) => {
  const course = await courseService.createCourse(req.body);
  res.status(201).json({ success: true, data: course });
});
