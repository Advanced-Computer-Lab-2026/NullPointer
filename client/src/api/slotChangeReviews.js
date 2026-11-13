import http from './http';

// GET /api/slot-change-reviews?q=&page=<n> -> { items, meta }: staff-visible requests (REQ-043/044).
export const listSlotChangeReviews = ({ q, page }) =>
  http.get('/slot-change-reviews', { params: { q, page } }).then((res) => res.data.data);

// GET /api/slot-change-reviews/:id -> one staff-visible request with its response and history (REQ-046).
export const getSlotChangeReview = (id) =>
  http.get(`/slot-change-reviews/${encodeURIComponent(id)}`).then((res) => res.data.data);
