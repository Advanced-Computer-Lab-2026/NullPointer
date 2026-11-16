import http from './http';

const studentPath = (studentId) => `/advising-courses/students/${encodeURIComponent(studentId)}`;

// REQ-063 and REQ-073: GET -> { student, term, status, isEditable, allowedHours, maximumHours, mandatoryHours,
// candidates: [{ courseCode, courseName, creditHours, reason, selected, removalRequest }], removedCourses }
export const getAdvisingCourses = (studentId, params) =>
  http.get(studentPath(studentId), { params }).then((res) => res.data.data);

// REQ-063: PUT with { termId, courseCodes } -> chooses the mandatory courses of the draft; same shape as above
export const saveMandatoryCourses = (studentId, body) =>
  http.put(`${studentPath(studentId)}/mandatory`, body).then((res) => res.data.data);
// REQ-071/072: GET -> { term, isEditable, courses: [{ courseCode, courseName, creditHours, slotsPicked, offered, added }],
// eligible: [{ courseCode, courseName, creditHours, type, recommendedSemester }], addBlockedReason, bachelorTerm }.
// `courses` are the draft's non-mandatory courses; `eligible` are the courses that can still be added (REQ-070).
export const getDraftCourses = (studentId, params) =>
  http.get(`${studentPath(studentId)}/courses`, { params }).then((res) => res.data.data);

// REQ-071: POST { termId, courseCode } -> adds the eligible course to the draft; the answer is the same shape as above
export const addDraftCourse = (studentId, body) =>
  http.post(`${studentPath(studentId)}/courses`, body).then((res) => res.data.data);

// REQ-072: DELETE -> removes a non-mandatory course and its slots; the answer is the same shape plus `draft`, the
// whole draft as getDraft returns it (its entries and version changed)
export const removeDraftCourse = (studentId, courseCode, params) =>
  http
    .delete(`${studentPath(studentId)}/courses/${encodeURIComponent(courseCode)}`, { params })
    .then((res) => res.data.data);
