import http from './http';

// REQ-088: GET /api/my-extra-hours?page=&limit= -> { items, meta }
// The logged-in advising student's Coordinator-approved extra-hours requests, newest first.
export const listMyExtraHours = ({ page = 1, limit = 20 } = {}) =>
  http.get('/my-extra-hours', { params: { page, limit } }).then((res) => res.data.data);

// REQ-088: GET /api/my-extra-hours/:id -> one approved request with its courses, rates, subtotals and totals.
export const getMyExtraHours = (id) =>
  http.get(`/my-extra-hours/${id}`).then((res) => res.data.data);

// REQ-097: GET /api/my-extra-hours/history?page=&limit= -> { items, meta }
// The student's payment and deferred-charge records, newest first.
export const listMyPaymentHistory = ({ page = 1, limit = 20 } = {}) =>
  http.get('/my-extra-hours/history', { params: { page, limit } }).then((res) => res.data.data);
