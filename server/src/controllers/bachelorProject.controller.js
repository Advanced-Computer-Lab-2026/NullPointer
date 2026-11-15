import { asyncHandler } from '../utils/asyncHandler.js';
import * as service from '../services/bachelorProject.service.js';

export const getOne = asyncHandler(async (req, res) => {
  const data = await service.getBachelorProjectView(req.user, req.params.studentId, req.query);
  res.json({ success: true, data });
});

export const create = asyncHandler(async (req, res) => {
  const data = await service.createBachelorProject(req.user, req.body);
  res.status(201).json({ success: true, data });
});