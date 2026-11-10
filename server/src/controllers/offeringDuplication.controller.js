import { asyncHandler } from '../utils/asyncHandler.js';
import { duplicateOfferings } from '../services/offeringDuplication.service.js';

export const duplicate = asyncHandler(async (req, res) => {
  const result = await duplicateOfferings(req.body);
  res.status(201).json({ success: true, data: result });
});
