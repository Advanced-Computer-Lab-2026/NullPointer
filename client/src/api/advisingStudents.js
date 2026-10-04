import http from './http';

// GET /api/advising-students -> array of students (REQ-050)
export const getAdvisingStudents = () =>
  http.get('/advising-students').then((res) => res.data.data);

// GET /api/advising-students/search?search=... -> array of matching students (REQ-051)
export const searchAdvisingStudents = (search) =>
  http.get('/advising-students/search', { params: { search } }).then((res) => res.data.data);