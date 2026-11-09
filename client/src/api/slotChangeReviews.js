import http from './http';

// GET /api/slot-change-reviews?page=<n> -> { items, meta }: requests visible to the staff member (REQ-043).
export const listSlotChangeReviews = ({ page }) =>
  http.get('/slot-change-reviews', { params: { page } }).then((res) => res.data.data);
