import { asyncHandler } from '../utils/asyncHandler.js';
import * as swapDestinationService from '../services/swapDestination.service.js';

// GET /api/swap-destinations/terms: the terms in which the logged-in student has a schedule.
export const listMyScheduleTerms = asyncHandler(async (req, res) => {
  const terms = await swapDestinationService.listMyScheduleTerms(req.user._id);
  res.json({ success: true, data: terms });
});

// GET /api/swap-destinations?term=: the student's group and its eligible destination groups.
export const getSwapDestinations = asyncHandler(async (req, res) => {
  const result = await swapDestinationService.getSwapDestinations(req.user._id, req.query.term);
  res.json({ success: true, data: result });
});
