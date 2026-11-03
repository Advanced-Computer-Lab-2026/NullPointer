import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from '../config/constants.js';

// REQ-005: an in-app notification for one user. Features create them with notifyEvent() (see services/notification.service.js
// and config/notificationEvents.js). Notifications are never deleted, only marked as read.
const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // who receives it
    type: { type: String, enum: NOTIFICATION_TYPES, default: 'general', required: true },
    event: { type: String, trim: true }, // the key in NOTIFICATION_EVENTS that produced it, for example 'swap.completed'
    title: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    // Optional pointer to the record the notification is about, for example { kind: 'Schedule', id: ... }.
    ref: {
      kind: { type: String, trim: true },
      id: { type: mongoose.Schema.Types.ObjectId },
    },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  { timestamps: true },
);

// The list, the unread filter and the unread counter all query by user (+ isRead), newest first.
notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 });

export default mongoose.model('Notification', notificationSchema);
