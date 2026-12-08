import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import { sendCsv } from '../utils/csvExport.js';
import * as service from '../services/examSchedule.service.js';

// Final exam schedule (Sprint 3), /api/exam-schedules. Owner: Omar Elhousseiny.

// GET / ?term= -> { term, defaults, schedule }
export const get = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getExamScheduleView(req.query) });
});

// GET /terms -> every term with its exam timetable status
export const terms = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listExamTerms() });
});

// POST /generate -> the new draft
export const generate = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.generateExamSchedule(req.body, req.user) });
});

// PATCH /:id/exams/:examId -> the schedule
export const moveExam = asyncHandler(async (req, res) => {
  const data = await service.moveExam(req.params.id, req.params.examId, req.body, req.user);
  res.json({ success: true, data });
});

// POST /:id/publish -> the schedule
export const publish = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.publishExamSchedule(req.params.id, req.body, req.user) });
});

// POST /:id/unpublish -> the schedule
export const unpublish = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.unpublishExamSchedule(req.params.id, req.user) });
});

// GET /:id/conflicts ?type&page&limit -> { items, meta }
export const conflicts = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listExamConflicts(req.params.id, req.query, parsePage(req.query)) });
});

// GET /:id/conflicts/export ?type -> CSV download of the conflict report
export const exportConflictsCsv = asyncHandler(async (req, res) => {
  const { fileName, csv } = await service.exportExamConflicts(req.params.id, req.query);
  sendCsv(res, fileName, csv);
});

// GET /:id/export -> CSV download
export const exportCsv = asyncHandler(async (req, res) => {
  const { fileName, csv } = await service.exportExamSchedule(req.params.id);
  sendCsv(res, fileName, csv);
});
