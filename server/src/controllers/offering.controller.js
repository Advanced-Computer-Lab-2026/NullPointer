import { asyncHandler } from '../utils/asyncHandler.js';
import * as offeringService from '../services/offering.service.js';

// Creates the offering and returns its embedded slots, identifiers and calculated capacities.
export const createOffering = asyncHandler(async (req, res) => {
  const offering = await offeringService.createOffering(req.body);
  res.status(201).json({ success: true, data: { offering } });
});
