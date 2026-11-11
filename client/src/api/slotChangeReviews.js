import http from './http';

// Removes empty optional filters so the API receives only filters the user selected.
const providedParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined),
  );

// GET /api/slot-change-reviews -> staff-visible requests filtered by search, status, Advisor, course and date.
export const listSlotChangeReviews = (params) =>
  http.get('/slot-change-reviews', { params: providedParams(params) }).then((res) => res.data.data);

// GET /api/slot-change-reviews/filter-options -> course codes visible to the authorized staff member.
export const listSlotChangeReviewCourses = () =>
  http.get('/slot-change-reviews/filter-options').then((res) => res.data.data.courses);
