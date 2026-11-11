import http from './http';

// GET /api/slot-change-reviews?q=&page=<n> -> { items, meta }: staff-visible requests (REQ-043/044).
export const listSlotChangeReviews = ({ q, page }) =>
  http.get('/slot-change-reviews', { params: { q, page } }).then((res) => res.data.data);
