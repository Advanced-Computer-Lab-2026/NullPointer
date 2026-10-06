import http from './http';

// Fired after notifications change so the bell in the top bar refreshes its number (REQ-005).
export const NOTIFICATIONS_CHANGED = 'notifications:changed';
const announceChange = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));

// GET /api/notifications?page=&limit=&unread= -> { items, meta } (REQ-005)
export const getNotifications = ({ page = 1, limit = 10, unread = false } = {}) =>
  http
    .get('/notifications', { params: { page, limit, unread } })
    .then((res) => ({ items: res.data.data, meta: res.data.meta }));

// GET /api/notifications/unread-count -> number
export const getUnreadCount = () =>
  http.get('/notifications/unread-count').then((res) => res.data.data.count);

// PATCH /api/notifications/:id/read -> the updated notification
export const markNotificationRead = (id) =>
  http.patch(`/notifications/${id}/read`).then((res) => {
    announceChange();
    return res.data.data;
  });

// PATCH /api/notifications/read-all -> { updated }
export const markAllNotificationsRead = () =>
  http.patch('/notifications/read-all').then((res) => {
    announceChange();
    return res.data.data;
  });
