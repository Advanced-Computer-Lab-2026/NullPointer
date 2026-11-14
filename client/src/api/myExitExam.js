import http from './http';

// My exit-exam requests (REQ-115), served at /api/my-exit-exam-requests. Owner: Abdulrahman Mohamed.
const requestPath = (id) => `/my-exit-exam-requests/${encodeURIComponent(id)}`;

// GET -> { items: [{ id, courseCode, reason, status, requestedAt, advisor, decision: { by, at, note } | null,
// history }], meta: { page, limit, total, pages } }. params: page, limit, status (all optional)
export const listMyExitExamRequests = ({ status, page } = {}) =>
  http.get('/my-exit-exam-requests', { params: { status: status || undefined, page } }).then((res) => res.data.data);

// GET -> one of my requests with its history (oldest first)
export const getMyExitExamRequest = (id) => http.get(requestPath(id)).then((res) => res.data.data);
