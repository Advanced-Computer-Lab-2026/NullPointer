import { asyncHandler } from '../utils/asyncHandler.js';
import { createExitExamRequest } from '../services/exitExamRequest.service.js';

// POST /api/exit-exam-requests { studentId, courseCode, reason }: an advisor requests an exit exam (REQ-108).
export const create = asyncHandler(async (req, res) => {
  const { studentId, courseCode, reason } = req.body;
  const request = await createExitExamRequest(req.user, { studentId, courseCode, reason });
  res.status(201).json({ success: true, data: request });
});
