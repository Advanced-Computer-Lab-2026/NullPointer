import { asyncHandler } from '../utils/asyncHandler.js';
import * as eligibleCoursesService from '../services/eligibleCourses.service.js';

// GET /api/eligible-courses/students/:studentId?termId= (REQ-070)
export const getEligibleCourses = asyncHandler(async (req, res) => {
  const data = await eligibleCoursesService.getEligibleCourses(req.user, req.params.studentId, {
    termId: req.query.termId,
    page: req.query.page,
    limit: req.query.limit,
  });
  res.json({ success: true, data });
});
