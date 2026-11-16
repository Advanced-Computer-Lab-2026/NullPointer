import { asyncHandler } from '../utils/asyncHandler.js';
import * as termService from '../services/term.service.js';
import { recordStandingsForTerm } from '../services/probationStanding.service.js';

// Return stored terms and pagination metadata for administrator term selection.
export const listTerms = asyncHandler(async (req, res) => {
  const { items, meta } = await termService.listTerms(req.query);
  res.json({ success: true, data: items, meta });
});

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

// REQ-118: counts the term's standings for every advising student and emails the probation warnings that are due.
export const recordTermStandings = asyncHandler(async (req, res) => {
  const result = await recordStandingsForTerm(req.params.termId);
  res.json({ success: true, data: result });
});
