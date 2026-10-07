import Notification from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';

// REQ-005. For other features: call createNotification() when something happens that a user should know about.
// Example: await createNotification({ user: advisorId, type: 'advising', title: 'New student', message: '...' });
export const createNotification = ({ user, type = 'general', title, message, ref }) =>
  Notification.create({ user, type, title, message, ref });

// The logged-in user's own notifications, newest first. `unreadOnly` filters to the unread ones.
export const listMyNotifications = async (userId, { page = 1, limit = 20, unreadOnly = false } = {}) => {
  const filter = { user: userId };
  if (unreadOnly) filter.isRead = false;

  const [items, total] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
  ]);

  return { items, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
};

export const countMyUnread = (userId) => Notification.countDocuments({ user: userId, isRead: false });

// Marks one notification as read. The filter includes the user, so nobody can touch someone else's notification
// (it answers 404, the same as a missing one).
export const markAsRead = async (userId, notificationId) => {
  const notification = await Notification.findOne({ _id: notificationId, user: userId });
  if (!notification) throw ApiError.notFound('Notification not found');

  if (!notification.isRead) {
    notification.isRead = true;
    notification.readAt = new Date();
    await notification.save();
  }
  return notification.toObject();
};

export const markAllAsRead = async (userId) => {
  const result = await Notification.updateMany(
    { user: userId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
  );
  return { updated: result.modifiedCount };
};
