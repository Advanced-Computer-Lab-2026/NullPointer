import User from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';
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
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  
  console.log('--- LOGIN DEBUG ---');
  console.log('Queried Email:', normalizedEmail);
  console.log('Found User:', user ? { email: user.email, isActive: user.isActive, role: user.role } : 'NOT FOUND');

  const passwordOk = user ? await user.comparePassword(password) : false;
  if (!passwordOk) throw ApiError.unauthorized('Invalid email or password'); // same message for unknown email and wrong password
  
  if (!user.isActive) throw ApiError.forbidden('This account is inactive');
  return { token: signToken(user), user };
}

// REQ-003: revoke the token that made this request. `token` is req.token from the authenticate middleware.
export async function logout(user, token) {
  if (!token?.jti) return; // an old token without an id cannot be revoked; it simply expires on its own
  await RevokedToken.create({ jti: token.jti, user: user._id, expiresAt: new Date(token.exp * 1000) });
}