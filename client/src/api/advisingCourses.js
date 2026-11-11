import http from './http';

const studentPath = (studentId) => `/advising-courses/students/${encodeURIComponent(studentId)}`;

// REQ-063 and REQ-073: GET -> { student, term, status, isEditable, allowedHours, maximumHours, mandatoryHours,
// candidates: [{ courseCode, courseName, creditHours, reason, selected, removalRequest }], removedCourses }
export const getAdvisingCourses = (studentId, params) =>
  http.get(studentPath(studentId), { params }).then((res) => res.data.data);

// REQ-063: PUT with { termId, courseCodes } -> chooses the mandatory courses of the draft; same shape as above
export const saveMandatoryCourses = (studentId, body) =>
  http.put(`${studentPath(studentId)}/mandatory`, body).then((res) => res.data.data);
