import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/myExitExam.service.js';

export const list = asyncHandler(async (req, res) => {
  const data = await service.listMine(req.user, req.query, parsePage(req.query));
  res.json({ success: true, data });
});

export const getOne = asyncHandler(async (req, res) => {
  const data = await service.getMine(req.user, req.params.id);
  res.json({ success: true, data });
});
