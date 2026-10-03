<<<<<<< HEAD
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendResetTokenEmail } from '../services/emailOTP.service.js';
import * as authService from '../services/auth.service.js';
import { hashPassword } from '../utils/password.js';
=======
import { asyncHandler } from '../utils/asyncHandler.js';
import * as authService from '../services/auth.service.js';
>>>>>>> origin/dev

export const login = asyncHandler(async (req, res) => {
  const { token, user } = await authService.login(req.body.email, req.body.password);
  res.json({ success: true, data: { token, user: authService.toPublicUser(user) } });
});

<<<<<<< HEAD
export const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: authService.toPublicUser(req.user) } });
});

export const requestPasswordReset = asyncHandler(async (req, res) => {
  const { email } = req.body;
  console.log('--- PASSWORD RESET DEBUG ---');
  console.log('Received email body:', JSON.stringify(email));

  const user = await User.findOne({ email: email?.toLowerCase().trim() });
  console.log('Query result (user found):', user);

  if (!user || !user.isActive) {
    console.log('User not found or inactive. Exiting early.');
    return res.status(200).json({ success: true, message: 'If that email exists, an OTP has been sent.' });
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);

  user.resetToken = otp;
  user.resetTokenExpires = tokenExpires;
  await user.save();
  console.log('Successfully saved resetToken to DB!');

  try {
    await sendResetTokenEmail(user.email, otp);
  } catch (error) {
    console.error('SMTP Error (Ignored for local test). Generated OTP:', otp);
  }

  return res.status(200).json({ success: true, message: 'OTP sent successfully.' });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { email, otp, newPassword } = req.body;

  const user = await User.findOne({
    email: email?.toLowerCase().trim(),
    resetToken: otp,
    resetTokenExpires: { $gt: Date.now() },
  });

  if (!user || !user.isActive) {
    return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
  }

  user.passwordHash = await hashPassword(newPassword);
  user.resetToken = undefined;
  user.resetTokenExpires = undefined;
  await user.save();

  res.status(200).json({ success: true, message: 'Password has been reset successfully.' });
});
=======
// Returns the logged-in user; the frontend calls it on page load to restore the session.
export const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: authService.toPublicUser(req.user) } });
});
>>>>>>> origin/dev
