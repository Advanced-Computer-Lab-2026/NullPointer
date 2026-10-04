import http from './http';

// GET /api/advising-students -> array of students (REQ-050)
export const getAdvisingStudents = () =>
  http.get('/advising-students').then((res) => res.data.data);
