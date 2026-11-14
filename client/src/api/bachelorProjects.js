import http from './http';

// GET /api/bachelor-projects/:studentId?season=Winter (REQ-060)
export const getBachelorProject = (studentId, season) =>
  http
    .get(`/bachelor-projects/${encodeURIComponent(studentId)}`, { params: season ? { season } : {} })
    .then((res) => res.data.data);

// POST /api/bachelor-projects { studentId, season, courseIds } (REQ-060)
export const createBachelorProject = (body) =>
  http.post('/bachelor-projects', body).then((res) => res.data.data);