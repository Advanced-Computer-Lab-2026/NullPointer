import { asyncHandler } from '../utils/asyncHandler.js';
import * as scheduleService from '../services/schedule.service.js';
import { renderSchedulePdf, scheduleFileName } from '../services/schedulePdf.service.js';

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

// GET /api/schedules/me/pdf (REQ-049): download my processed schedule as a PDF.
// ?disposition=inline opens it in the browser instead (used by the Print button).
export const downloadMyPdf = asyncHandler(async (req, res) => {
  const { termId, disposition } = req.query;
  const data = await scheduleService.getMyProcessedScheduleForExport(req.user, { termId });
  const pdf = await renderSchedulePdf(data);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${disposition}; filename="${scheduleFileName(data)}"`,
    'Content-Length': pdf.length,
    'Cache-Control': 'no-store',
  });
  res.send(pdf);
});
