import { asyncHandler } from '../utils/asyncHandler.js';
import * as advisingCoursesService from '../services/advisingCourses.service.js';

// GET /api/advising-courses/students/:studentId (REQ-063, 073): the mandatory candidates, the chosen ones and the allowance
export const getCourses = asyncHandler(async (req, res) => {
  const data = await advisingCoursesService.getAdvisingCourses(req.user, req.params.studentId, {
    termId: req.query.termId,
  });
  res.json({ success: true, data });
});

// PUT /api/advising-courses/students/:studentId/mandatory (REQ-063): choose the mandatory courses of the draft
export const saveMandatory = asyncHandler(async (req, res) => {
  const data = await advisingCoursesService.saveMandatoryCourses(
    req.user,
    req.params.studentId,
    req.body,
  );
  res.json({ success: true, data });
});
