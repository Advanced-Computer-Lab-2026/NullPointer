import http from './http';

// REQ-097: GET /api/my-extra-hours/history?page=&limit= -> { items, meta }
// The student's payment and deferred-charge records, newest first.
export const listMyPaymentHistory = ({ page = 1, limit = 20 } = {}) =>
  http.get('/my-extra-hours/history', { params: { page, limit } }).then((res) => res.data.data);
