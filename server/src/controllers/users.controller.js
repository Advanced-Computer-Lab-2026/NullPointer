import { asyncHandler } from '../utils/asyncHandler.js';
import * as usersService from '../services/users.service.js';

// REQ-010
export const list = asyncHandler(async (req, res) => {
  const { items, meta } = await usersService.listUsers(req.query);
  res.json({ success: true, data: items, meta });
});

export const setStatus = asyncHandler(async (req, res) => {
  const account = await usersService.setAccountStatus(req.user, req.params.id, req.body.isActive);
  res.json({ success: true, data: account });
});
