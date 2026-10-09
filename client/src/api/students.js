import http from './http';

// GET /api/students?page&limit&q&studentType&advisor&major&currentSemester&academicStanding&workflowStatus&blockingStep&accountStatus
// -> { items, meta } (coordinator/administrator, REQ-006 to 008). Empty params are not sent.
export const getStudents = (params = {}) =>
  http
    .get('/students', {
      params: Object.fromEntries(
        Object.entries(params).filter(
          ([, value]) => value !== '' && value !== null && value !== undefined,
        ),
      ),
    })
    .then((res) => ({ items: res.data.data, meta: res.data.meta }));

// GET /api/students/:id -> one student's details (coordinator/administrator, REQ-009).
export const getStudent = (id) => http.get(`/students/${id}`).then((res) => res.data.data);
