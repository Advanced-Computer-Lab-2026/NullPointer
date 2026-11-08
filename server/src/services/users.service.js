import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

// Escapes characters that have a special meaning in a regular expression, so a search for "a.b" matches "a.b" only.
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The account fields the administrator screens need (never the password hash).
export const toAccount = (user) => ({
  id: String(user._id),
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  isActive: user.isActive,
  statusChangedAt: user.statusChangedAt ?? null,
  statusChangedBy: user.statusChangedBy ? String(user.statusChangedBy) : null,
});

// REQ-010: all accounts of every role, with optional search (name or email), role and status filters.
export const listUsers = async ({ search, role, status, page = 1, limit = 10 } = {}) => {
  const filter = {};
  if (role) filter.role = role;
  if (status) filter.isActive = status === 'active';
  if (search) {
    const pattern = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ fullName: pattern }, { email: pattern }];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ fullName: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  return {
    items: users.map(toAccount),
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  };
};

// REQ-010: activate or deactivate an account. Nothing is deleted: only `isActive` and the audit fields change.
// A deactivated account cannot log in (REQ-001) and its existing logins stop working at once (authenticate checks isActive).
// `actor` is req.user (the administrator).
export const setAccountStatus = async (actor, targetId, isActive) => {
  // An administrator who deactivates their own account could lock everyone out.
  if (String(actor._id) === String(targetId)) {
    throw ApiError.forbidden('You cannot activate or deactivate your own account');
  }

  const user = await User.findById(targetId);
  if (!user) throw ApiError.notFound('User not found');

  if (user.isActive !== isActive) {
    const statusChangedAt = new Date();
    await User.updateOne(
      { _id: targetId },
      { $set: { isActive, statusChangedAt, statusChangedBy: actor._id } },
    );
    user.isActive = isActive;
    user.statusChangedAt = statusChangedAt;
    user.statusChangedBy = actor._id;
  }
  return toAccount(user);
};
