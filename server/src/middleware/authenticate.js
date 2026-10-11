import { verifyToken } from '../utils/jwt.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import User from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';

// Requires the header "Authorization: Bearer <token>".
// Sets req.user and req.token ({ jti, exp }). Rejects invalid, expired and logged-out tokens and inactive accounts.
// Usage: router.get('/', authenticate, controller.list)   or   router.use(authenticate)
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw ApiError.unauthorized();

  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    throw ApiError.unauthorized('Invalid or expired token');
  }

  // REQ-003: was this token logged out? (tokens issued before logout existed have no jti and are skipped)
  if (payload.jti && (await RevokedToken.exists({ jti: payload.jti }))) {
    throw ApiError.unauthorized('This session has been logged out');
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) throw ApiError.unauthorized('Account not found or inactive');
  req.user = user;
  req.token = { jti: payload.jti, exp: payload.exp }; // exp is in seconds since 1970
  next();
});
