import http from './http';

// POST /api/graduation-plans { studentId, terms } -> the new draft plan
//   { _id, status, terms: [{ order, season, courseCodes, creditHours }], exitExamRequest, history } (REQ-103)
// `studentId` is a student ID such as 64-10001 or a Student _id. `terms` = [{ season, courseCodes }]: the term the
// advisor chose for every remaining course (Winter, Spring or Summer); order and credit hours are worked out by the server.
export const createGraduationPlan = (studentId, terms) =>
  http.post('/graduation-plans', { studentId, terms }).then((res) => res.data.data);

// GET /api/graduation-plans/exit-exam/:studentId -> the student's approved exit exam
//   { _id, courseCode, reason, decidedAt, responseNote }, or null when there is none (REQ-103).
// It lets ONE failed remaining course stay without a term; the create page shows it next to the remaining courses.
export const getApprovedExitExam = (studentId) =>
  http
    .get(`/graduation-plans/exit-exam/${encodeURIComponent(studentId)}`)
    .then((res) => res.data.data.exitExam);

// GET /api/graduation-plans/draft/:studentId -> the draft this advisor already saved for the student
//   { _id, status, terms: [{ order, season, courseCodes, creditHours }], exitExamRequest, history, updatedAt }, or null.
// The page opens it for editing, so a plan saved earlier is found again (REQ-103, REQ-104).
export const getDraftGraduationPlan = (studentId) =>
  http
    .get(`/graduation-plans/draft/${encodeURIComponent(studentId)}`)
    .then((res) => res.data.data.plan);

// PATCH /api/graduation-plans/:id { terms } -> the draft plan with its new terms (REQ-104)
// Replaces all the terms of a draft; the draft may be unfinished (some courses left unassigned, even no term at all).
export const updateGraduationPlan = (id, terms) =>
  http.patch(`/graduation-plans/${encodeURIComponent(id)}`, { terms }).then((res) => res.data.data);
