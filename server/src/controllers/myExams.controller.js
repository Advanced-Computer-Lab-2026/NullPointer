import { asyncHandler } from '../utils/asyncHandler.js';
import { getMyExams } from '../services/myExams.service.js';

// GET /api/my-exams ?term= (Sprint 3): the logged-in student's published final exams. Owner: Omar Elhousseiny.
export const list = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await getMyExams(req.user, req.query) });
});
