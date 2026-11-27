import http from './http';

// REQ-102 (option two): the Coordinator or Administrator decides the advising students' requests to cancel paid or
// deferred extra hours. Owner: Omar Ahmed.

// GET /api/extra-hours-reversals?page=&limit=&status=&studentId= -> { items, meta }, newest first
export const listCancellationRequests = ({ page = 1, limit = 20, status, studentId } = {}) =>
  http
    .get('/extra-hours-reversals', { params: { page, limit, status, studentId } })
    .then((res) => res.data.data);

// GET /api/extra-hours-reversals/:id -> one request with the student's reason, the decision, the extra-hours request,
// its payment or deferred charge and what approving does to the advising schedule ({ action, canDecide, ... })
export const getCancellationRequest = (id) =>
  http.get(`/extra-hours-reversals/${id}`).then((res) => res.data.data);

// POST /api/extra-hours-reversals/:id/approve { note? } -> the request after the refund or cancelled charge, plus
// removedCourses
export const approveCancellation = (id, note) =>
  http.post(`/extra-hours-reversals/${id}/approve`, { note }).then((res) => res.data.data);

// POST /api/extra-hours-reversals/:id/reject { note } -> the rejected request
export const rejectCancellation = (id, note) =>
  http.post(`/extra-hours-reversals/${id}/reject`, { note }).then((res) => res.data.data);
