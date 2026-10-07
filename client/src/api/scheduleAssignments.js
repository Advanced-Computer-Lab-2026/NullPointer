import http from './http';

// GET /api/schedule-assignments/terms -> [{ _id, academicYear, season }] (REQ-030)
export const getAssignmentTerms = () =>
  http.get('/schedule-assignments/terms').then((res) => res.data.data);

// GET /api/schedule-assignments/cohort?term=&major=&semester= -> { groups, students } (REQ-030)
export const getCohort = ({ term, major, semester }) =>
  http
    .get('/schedule-assignments/cohort', { params: { term, major, semester } })
    .then((res) => res.data.data);

// POST /api/schedule-assignments/auto { term, major, semester } -> { assigned, failed, groups } (REQ-030)
export const autoAssign = (body) =>
  http.post('/schedule-assignments/auto', body).then((res) => res.data.data);

// PUT /api/schedule-assignments/students/:studentId { term, groupNumber }
// -> { student, groupNumber, previousGroupNumber, scheduleId } (REQ-030)
export const assignStudent = (studentId, body) =>
  http.put(`/schedule-assignments/students/${studentId}`, body).then((res) => res.data.data);
