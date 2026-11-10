import http from './http';

// Extra-hours requests (REQ-083 to 087, 095, 096), served at /api/extra-hours. Owner: Eslam.
const studentPath = (studentId) => `/extra-hours/students/${encodeURIComponent(studentId)}`;
const requestPath = (id) => `/extra-hours/${encodeURIComponent(id)}`;

// REQ-083: GET -> { student, term, eligibility (the student's hours picture), courses: [{ id, code, name, hours,
// isRepeat, rate }] } for the request form (the student's assigned Advisor)
export const getRequestOptions = (studentId, params = {}) =>
  http.get(`${studentPath(studentId)}/options`, { params }).then((res) => res.data.data);

// REQ-083: POST { termId?, courseIds } -> { id, status, totalHours, totalCost, courses }
export const requestExtraHours = (studentId, body) =>
  http.post(studentPath(studentId), body).then((res) => res.data.data);

// REQ-084/085/086/095: GET -> { items, meta: { page, limit, total, pages } }. params: page, limit, studentId,
// advisorId, status, settlementOption, settlementStatus, termId (all optional, they combine)
export const listExtraHoursRequests = (params = {}) =>
  http.get('/extra-hours', { params }).then((res) => res.data.data);

// REQ-095: GET -> one request with its status and decision history (oldest first)
export const getExtraHoursRequest = (id) => http.get(requestPath(id)).then((res) => res.data.data);

// REQ-087: POST { decision: 'approved' | 'rejected', note } -> the updated request (Coordinator)
export const decideExtraHoursRequest = (id, body) =>
  http.post(`${requestPath(id)}/decision`, body).then((res) => res.data.data);

// REQ-096: POST -> the withdrawn request (Advisor)
export const withdrawExtraHoursRequest = (id) =>
  http.post(`${requestPath(id)}/withdraw`, {}).then((res) => res.data.data);
