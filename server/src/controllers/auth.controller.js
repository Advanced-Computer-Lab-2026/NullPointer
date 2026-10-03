import { asyncHandler } from '../utils/asyncHandler.js';
import * as authService from '../services/auth.service.js';

export const login = asyncHandler(async (req, res) => {
  const { token, user } = await authService.login(req.body.email, req.body.password);
  res.json({ success: true, data: { token, user: authService.toPublicUser(user) } });
});

// Returns the logged-in user; the frontend calls it on page load to restore the session.
export const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: authService.toPublicUser(req.user) } });
});

// REQ-003
export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.user, req.token);
  res.json({ success: true, data: { message: 'Logged out' } });
});
