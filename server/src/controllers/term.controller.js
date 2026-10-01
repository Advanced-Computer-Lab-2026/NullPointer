import { asyncHandler } from '../utils/asyncHandler.js';
import * as termService from '../services/term.service.js';

// Creates an academic term and returns its stored dates and identifier.
export const createTerm = asyncHandler(async (req, res) => {
  const term = await termService.createTerm(req.body);
  res.status(201).json({ success: true, data: { term } });
});

// Updates the requested term and returns its latest stored values.
export const updateTerm = asyncHandler(async (req, res) => {
  const term = await termService.updateTerm(req.params.termId, req.body);
  res.json({ success: true, data: { term } });
});
