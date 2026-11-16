import http from './http';

// REQ-102: the Coordinator or Administrator refunds a paid extra-hours charge to the student's wallet or cancels an
// unpaid deferred charge. Owner: Omar Ahmed.

// GET /api/extra-hours-reversals?page=&limit=&status=&studentId= -> { items, meta }
// Paid and deferred requests (which can be reversed) and refunded or cancelled ones, newest decision first.
export const listReversibleRequests = ({ page = 1, limit = 20, status, studentId } = {}) =>
  http
    .get('/extra-hours-reversals', { params: { page, limit, status, studentId } })
    .then((res) => res.data.data);

// GET /api/extra-hours-reversals/:id -> one request with its record, its reversal and what a reversal does to the
// term's advising schedule ({ action: 'refund' | 'cancel_charge' | null, canReverse, schedule, record, ... })
export const getReversibleRequest = (id) =>
  http.get(`/extra-hours-reversals/${id}`).then((res) => res.data.data);

// POST /api/extra-hours-reversals/:id/reverse { reason } -> the request after the reversal, plus removedCourses
export const reverseSettlement = (id, reason) =>
  http.post(`/extra-hours-reversals/${id}/reverse`, { reason }).then((res) => res.data.data);
