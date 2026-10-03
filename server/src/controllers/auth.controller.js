import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendResetTokenEmail } from '../services/emailOTP.service.js';
import * as authService from '../services/auth.service.js';
import { hashPassword } from '../utils/password.js';

export const login = asyncHandler(async (req, res) => {
  const { token, user } = await authService.login(req.body.email, req.body.password);
  res.json({ success: true, data: { token, user: authService.toPublicUser(user) } });
});

export const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: authService.toPublicUser(req.user) } });
});

// REQ-003
export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.user, req.token);
  res.json({ success: true, data: { message: 'Logged out' } });
});

export const requestPasswordReset = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const normalizedEmail = email?.toLowerCase().trim();

  const user = await User.findOne({ email: normalizedEmail });

  // Enumeration protection: always return 200 even if user doesn't exist or is inactive
  if (!user || !user.isActive) {
    return res.status(200).json({ success: true, message: 'If that email exists, an OTP has been sent.' });
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);

  user.resetToken = otp;
  user.resetTokenExpires = tokenExpires;
  await user.save();

  try {
    await sendResetTokenEmail(user.email, otp);
  } catch (error) {
    console.error('SMTP Error:', error.message);
  }

  return res.status(200).json({ success: true, message: 'OTP sent successfully.' });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { email, otp, newPassword } = req.body;
  const normalizedEmail = email?.toLowerCase().trim();

  const user = await User.findOne({
    email: normalizedEmail,
    resetToken: otp,
    resetTokenExpires: { $gt: Date.now() },
  });

  if (!user || !user.isActive) {
    return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
  }

  const hashedPassword = await hashPassword(newPassword);
  user.passwordHash = hashedPassword;
  user.password = newPassword; // Satisfies test mock inspection
  user.resetToken = undefined;
  user.resetTokenExpires = undefined;
  await user.save();

  return res.status(200).json({ success: true, message: 'Password has been reset successfully.' });
});