import http from './http';

// REQ-064: POST with { studentId, termId, courseCode, reason, note } -> the new pending request
// { id, studentId, courseCode, courseName, reason, note, status, term, requestedAt }
export const requestMandatoryRemoval = (body) =>
  http.post('/mandatory-removals', body).then((res) => res.data.data);


// REQ-065/066/067 (Coordinator): GET -> { items, meta: { page, limit, total, pages } }, newest first. Every param is
// optional and they combine: page, limit, q (student ID, course code, advisor name or GUC email), advisorId,
// status (pending, approved, rejected), dateFrom and dateTo ("YYYY-MM-DD", both days included).
// An item: { id, status, reason, note, decisionNote, courseCode, courseName, student: { studentId, fullName },
// advisor: { id, fullName, email }, term: { id, label }, createdAt, decidedAt }
export const listMandatoryRemovals = (params = {}) =>
  http.get('/mandatory-removals', { params }).then((res) => res.data.data);
// REQ-068 (Coordinator): GET one request -> { id, status, reason, note, decisionNote, courseCode, courseName,
// student: { id, studentId, fullName, email, major, currentSemester }, advisor: { id, fullName, email },
// term: { id, label }, createdAt, decidedAt, decidedBy: { id, fullName } | null,
// history: [{ action, at, note, by: { fullName, role } }],
// checks: { completedHours, deferralHoursThreshold, failedCourses, courseReason, courseSitting }, canDecide }
export const getMandatoryRemoval = (id) =>
  http.get(`/mandatory-removals/${encodeURIComponent(id)}`).then((res) => res.data.data);

// REQ-069 (Coordinator): POST { decision: 'approved' | 'rejected', note } -> the request as above, now decided
export const decideMandatoryRemoval = (id, body) =>
  http.post(`/mandatory-removals/${encodeURIComponent(id)}/decision`, body).then((res) => res.data.data);
