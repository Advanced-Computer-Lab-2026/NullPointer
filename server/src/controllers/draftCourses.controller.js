import { asyncHandler } from '../utils/asyncHandler.js';
import { getDraft } from '../services/advisingSchedule.service.js';
import {
  addCourseToDraft,
  getDraftCourses,
  removeCourseFromDraft,
} from '../services/draftCourses.service.js';

// GET /api/advising-courses/students/:studentId/courses (REQ-071/072): the draft's non-mandatory courses and what can be added
export const listCourses = asyncHandler(async (req, res) => {
  const data = await getDraftCourses(req.user, req.params.studentId, { termId: req.query.termId });
  res.json({ success: true, data });
});

// POST /api/advising-courses/students/:studentId/courses (REQ-071): add an eligible course to the draft
export const addCourse = asyncHandler(async (req, res) => {
  const data = await addCourseToDraft(req.user, req.params.studentId, req.body);
  res.status(201).json({ success: true, data });
});

// DELETE /api/advising-courses/students/:studentId/courses/:courseCode (REQ-072): remove a non-mandatory course.
// The answer carries the whole draft too, because its slots and its version changed: the editor shows it as it is now.
export const removeCourse = asyncHandler(async (req, res) => {
  const data = await removeCourseFromDraft(req.user, req.params.studentId, req.params.courseCode, {
    termId: req.query.termId,
  });
  const draft = await getDraft(req.user, req.params.studentId, { termId: data.term.id });
  res.json({ success: true, data: { ...data, draft } });
});
