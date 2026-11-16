import Notification from '../models/Notification.js';
import User from '../models/User.js';
import Student from '../models/Student.js';
import { NOTIFICATION_EVENTS, USERS } from '../config/notificationEvents.js';
import { ApiError } from '../utils/ApiError.js';

// REQ-005. Low level: one notification for one user. Features should call notifyEvent() below instead.
export const createNotification = ({ user, type = 'general', title, message, ref, event }) =>
  Notification.create({ user, type, title, message, ref, event });

const clip = (value, max) => String(value ?? '').slice(0, max);

// Who gets the event: the users named in payload.users, or every active user with the event's role.
// The person who did the action (payload.actor) is never notified about their own action.
// REQ-117: a named user whose role is not in the event's audience is skipped ("only events relevant to the student's
// type"), so for example a swap event never reaches an advising student even if a caller passes one by mistake.
async function resolveRecipients(event, payload) {
  let ids;
  if (event.recipients === USERS) {
    ids = (payload.users ?? []).map((user) => user?._id ?? user);
  } else {
    const found = await User.find({ role: event.recipients.role, isActive: true }).select('_id').lean();
    ids = found.map((user) => user._id);
  }
  const skip = payload.actor ? String(payload.actor?._id ?? payload.actor) : null;
  const seen = new Set();
  const unique = ids.filter((id) => {
    if (!id) return false;
    const key = String(id);
    if (key === skip || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (event.recipients !== USERS || unique.length === 0) return unique;
  const allowed = await User.find({ _id: { $in: unique }, role: { $in: event.audience } })
    .select('_id')
    .lean();
  const allowedIds = new Set(allowed.map((user) => String(user._id)));
  return unique.filter((id) => allowedIds.has(String(id)));
}

// REQ-117, 119, 120 and every Sprint 2 feature: call this AFTER your change is saved (never inside runInTransaction).
//   await notifyEvent('swap.completed', { users: [requesterUserId, otherUserId], requestId, newGroup: 4, actor: userId });
// The catalogue (config/notificationEvents.js) decides the type, title, message and recipients. Payload: `users` (user ids,
// for events sent to named people), `actor` (not notified), `requestId` (what the notification links to), and the details
// the event message uses. A failure here is logged and never undoes your change. In tests an unknown event key throws, so
// a typo is caught; in production it is only logged. Returns { sent }.
export async function notifyEvent(eventKey, payload = {}) {
  const event = NOTIFICATION_EVENTS[eventKey];
  if (!event) {
    const error = new Error(`Unknown notification event: ${eventKey}`);
    if (process.env.NODE_ENV !== 'production') throw error;
    console.error(error.message);
    return { sent: 0 };
  }
  try {
    const recipients = await resolveRecipients(event, payload);
    const ref = event.ref?.(payload);
    const results = await Promise.allSettled(
      recipients.map((user) =>
        createNotification({
          user,
          type: event.type,
          event: eventKey,
          title: clip(event.title(payload), 120),
          message: clip(event.message(payload), 1000),
          ref,
        }),
      ),
    );
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) console.error(`notifyEvent(${eventKey}): ${failed.length} notification(s) failed`, failed[0].reason);
    return { sent: results.length - failed.length };
  } catch (err) {
    console.error(`notifyEvent(${eventKey}) failed`, err);
    return { sent: 0 };
  }
}

// REQ-117: tells the student of a request (a Student `_id`, as stored on the request) about it. Looks up the student's
// user and calls notifyEvent with `users: [that user]`, so only the student whose request it is hears about it. Like
// notifyEvent it never throws: the change is already saved, so a failed lookup is only logged. Returns { sent }.
export async function notifyStudent(eventKey, studentId, payload = {}) {
  if (!NOTIFICATION_EVENTS[eventKey]) return notifyEvent(eventKey, payload); // throws for a typo outside production
  try {
    const student = studentId ? await Student.findById(studentId).select('user').lean() : null;
    if (!student?.user) return { sent: 0 };
    return await notifyEvent(eventKey, { ...payload, users: [student.user] });
  } catch (err) {
    console.error(`notifyStudent(${eventKey}) failed`, err);
    return { sent: 0 };
  }
}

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
