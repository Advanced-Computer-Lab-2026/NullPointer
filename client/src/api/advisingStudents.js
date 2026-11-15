import http from './http';

// GET /api/advising-students -> array of students (REQ-050)
export const getAdvisingStudents = () =>
  http.get('/advising-students').then((res) => res.data.data);

// GET /api/advising-students/search?search=... -> array of matching students (REQ-051)
export const searchAdvisingStudents = (search) =>
  http.get('/advising-students/search', { params: { search } }).then((res) => res.data.data);


// GET /api/advising-students/filter?advisor=...&major=...&blockingStep=... -> filtered students (REQ-052)
export const filterAdvisingStudents = (filters) =>
  http.get('/advising-students/filter', { params: filters }).then((res) => res.data.data);

// GET /api/advising-students/:id -> one advising student's details (REQ-053)
export const getAdvisingStudentDetails = (id) =>
  http.get(`/advising-students/${id}`).then((res) => res.data.data);

// GET /api/advising-students/:id/preferences -> the student's latest submitted preferences (REQ-058)
export const getAdvisingStudentPreferences = (id) =>
  http.get(`/advising-students/${id}/preferences`).then((res) => res.data.data);

// GET /api/advising-students/:id/advising-summary (REQ-059)
export const getAdvisingStudentSummary = (id) =>
  http.get(`/advising-students/${id}/advising-summary`).then((res) => res.data.data);

// GET /api/advising-students/find?studentId=64-10001 -> { id, studentId, fullName } (REQ-059)
export const findAdvisingStudent = (studentId) =>
  http.get('/advising-students/find', { params: { studentId } }).then((res) => res.data.data);