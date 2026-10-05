import { asyncHandler } from '../utils/asyncHandler.js';
import * as notificationService from '../services/notification.service.js';

// REQ-005: every handler works on req.user only, never on an id from the request.
export const list = asyncHandler(async (req, res) => {
  const { page, limit, unread } = req.query;
  const { items, meta } = await notificationService.listMyNotifications(req.user._id, {
    page,
    limit,
    unreadOnly: unread,
  });
  res.json({ success: true, data: items, meta });
});

export const unreadCount = asyncHandler(async (req, res) => {
  const count = await notificationService.countMyUnread(req.user._id);
  res.json({ success: true, data: { count } });
});

export const markRead = asyncHandler(async (req, res) => {
  const notification = await notificationService.markAsRead(req.user._id, req.params.id);
  res.json({ success: true, data: notification });
});

export const markAllRead = asyncHandler(async (req, res) => {
  const result = await notificationService.markAllAsRead(req.user._id);
  res.json({ success: true, data: result });
});
