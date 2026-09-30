import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { signToken } from '../utils/jwt.js';

// The user object the API and the frontend see (never includes the password hash).
export const toPublicUser = (user) => ({
  id: String(user._id),
  email: user.email,
  fullName: user.fullName,
  role: user.role,
  isActive: user.isActive,
});

// REQ-001: there is no sign-up, the account must already exist and be active.
export async function login(email, password) {
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
  const passwordOk = user ? await user.comparePassword(password) : false;
  if (!passwordOk) throw ApiError.unauthorized('Invalid email or password'); // same message for unknown email and wrong password
  if (!user.isActive) throw ApiError.forbidden('This account is inactive');
  return { token: signToken(user), user };
}
