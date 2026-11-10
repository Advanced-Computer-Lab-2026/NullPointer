import http from './http';

// REQ-064: POST with { studentId, termId, courseCode, reason, note } -> the new pending request
// { id, studentId, courseCode, courseName, reason, note, status, term, requestedAt }
export const requestMandatoryRemoval = (body) =>
  http.post('/mandatory-removals', body).then((res) => res.data.data);
