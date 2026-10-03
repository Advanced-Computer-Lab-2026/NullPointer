import { ApiError } from '../utils/ApiError.js';

// Use AFTER authenticate. Usage: router.post('/', authenticate, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), controller.create)
export const authorize =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
    next();
  };
