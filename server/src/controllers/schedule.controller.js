import { asyncHandler } from '../utils/asyncHandler.js';
import * as scheduleService from '../services/schedule.service.js';

// GET /api/schedules/me (REQ-031): my current weekly schedule
export const getMine = asyncHandler(async (req, res) => {
  const data = await scheduleService.getMyWeeklySchedule(req.user, { termId: req.query.termId });
  res.json({ success: true, data });
});

// GET /api/schedules/students/:studentId (REQ-031): a student's weekly schedule, for advisors, coordinators and admins
export const getStudents = asyncHandler(async (req, res) => {
  const data = await scheduleService.getStudentWeeklySchedule(req.user, req.params.studentId, {
    termId: req.query.termId,
  });
  res.json({ success: true, data });
});

// GET /api/schedules/me/courses (REQ-032): my registered courses with their credit hours and the total
export const getMyCourses = asyncHandler(async (req, res) => {
  const data = await scheduleService.getMyRegisteredCourses(req.user, { termId: req.query.termId });
  res.json({ success: true, data });
});

// GET /api/schedules/me/courses/:offeringId (REQ-033): one registered course's lecture, tutorial and lab details
export const getMyCourse = asyncHandler(async (req, res) => {
  const data = await scheduleService.getMyCourseDetails(req.user, req.params.offeringId, {
    termId: req.query.termId,
  });
  res.json({ success: true, data });
});