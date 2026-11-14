import http from './http';

// Schedule activity history (REQ-123, REQ-124), served at /api/schedule-activity. Coordinator and Administrator.

// GET -> { items, meta: { page, limit, total, pages }, student? }. params: student (a student's id), action
// ('processed' | 'reopened'), from, to (ISO date-times), page, limit (all optional, they combine)
export const listScheduleActivity = (params = {}) =>
  http.get('/schedule-activity', { params }).then((res) => res.data.data);
