import http from './http';

// GET /api/slot-change-reviews -> staff-visible requests filtered by search, status, Advisor, course and date.
export const listSlotChangeReviews = (params) =>
  http.get('/slot-change-reviews', { params }).then((res) => res.data.data);
