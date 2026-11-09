import http from './http';

// GET /api/eligible-courses/students/:studentId?termId&page&limit (advisor and coordinator, REQ-070).
// -> { student, term, items, meta }. `studentId` is a student ID such as 64-10001. Empty params are not sent.
export const getEligibleCourses = (studentId, params = {}) =>
  http
    .get(`/eligible-courses/students/${encodeURIComponent(studentId)}`, {
      params: Object.fromEntries(
        Object.entries(params).filter(
          ([, value]) => value !== '' && value !== null && value !== undefined,
        ),
      ),
    })
    .then((res) => res.data.data);
