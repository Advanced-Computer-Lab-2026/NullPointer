import { asyncHandler } from '../utils/asyncHandler.js';
import * as scheduleAssignmentService from '../services/scheduleAssignment.service.js';

// REQ-030: HTTP layer only; the rules live in scheduleAssignment.service.js.

// GET /terms: terms for the term picker.
export const listTerms = asyncHandler(async (_req, res) => {
  const terms = await scheduleAssignmentService.listTerms();
  res.json({ success: true, data: terms });
});

// GET /cohort: the cohort's published groups and eligible students.
export const getCohort = asyncHandler(async (req, res) => {
  const cohort = await scheduleAssignmentService.getCohort(req.query);
  res.json({ success: true, data: cohort });
});

// POST /auto: spreads the cohort's unassigned students over its groups.
export const autoAssign = asyncHandler(async (req, res) => {
  const result = await scheduleAssignmentService.autoAssign(req.body);
  res.json({ success: true, data: result });
});

// PUT /students/:studentId: assigns or reassigns one student to a group.
export const assignStudent = asyncHandler(async (req, res) => {
  const result = await scheduleAssignmentService.assignStudent(req.params.studentId, req.body);
  res.json({ success: true, data: result });
});
