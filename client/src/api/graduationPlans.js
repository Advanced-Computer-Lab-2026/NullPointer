import http from './http';

// POST /api/graduation-plan-drafts { studentId, terms } -> the new draft plan
//   { _id, status, terms: [{ order, season, courseCodes, creditHours }], exitExamRequest, history } (REQ-103)
// `studentId` is a student ID such as 64-10001 or a Student _id. `terms` = [{ season, semester, courseCodes }]: the
// remaining term the advisor chose for every remaining course; order and credit hours are worked out by the server.
export const createGraduationPlan = (studentId, terms, coveredByExitExam = false) =>
  http
    .post('/graduation-plan-drafts', { studentId, terms, coveredByExitExam })
    .then((res) => res.data.data);

// GET /api/graduation-plans/terms/:studentId -> the student's remaining terms in order, each with its credit-hour limit:
//   [{ season, semester, limit }] (REQ-103, REQ-104). The limits come from the server; the page never guesses them.
export const getPlanTerms = (studentId) =>
  http
    .get(`/graduation-plans/terms/${encodeURIComponent(studentId)}`)
    .then((res) => res.data.data.terms);

// GET /api/graduation-plans/exit-exam/:studentId -> the student's approved exit exam
//   { _id, courseCode, reason, decidedAt, responseNote }, or null when there is none (REQ-103).
// It lets ONE failed remaining course stay without a term; the create page shows it next to the remaining courses.
export const getApprovedExitExam = (studentId) =>
  http
    .get(`/graduation-plans/exit-exam/${encodeURIComponent(studentId)}`)
    .then((res) => res.data.data.exitExam);

// The same URL also answers `rejectedExitExam` (REQ-109): with no approved exit exam, this advisor's latest request for the
// student when the Coordinator rejected it ({ courseCode, reason, decidedAt, responseNote }), otherwise null.
export const getRejectedExitExam = (studentId) =>
  http
    .get(`/graduation-plans/exit-exam/${encodeURIComponent(studentId)}`)
    .then((res) => res.data.data.rejectedExitExam ?? null);

// GET /api/graduation-plans/draft/:studentId -> the draft this advisor already saved for the student
//   { _id, status, terms: [{ order, season, courseCodes, creditHours }], exitExamRequest, history, updatedAt }, or null.
// The page opens it for editing, so a plan saved earlier is found again (REQ-103, REQ-104).
export const getDraftGraduationPlan = (studentId) =>
  http
    .get(`/graduation-plans/draft/${encodeURIComponent(studentId)}`)
    .then((res) => res.data.data.plan);

// POST /api/graduation-plan-submits { studentId, terms, coveredByExitExam } -> the submitted plan (REQ-107)
// Submits the plan on the screen, with or without a saved draft: the draft (if any) becomes the submitted plan with
// these terms, otherwise the submitted plan is created. Send the full list of terms. The server checks the whole plan
// (every remaining course in a term, seasons, prerequisites, credit-hour limits) and answers 400 with every problem,
// or 409 when an accepted plan exists or this advisor already submitted one.
export const submitGraduationPlan = (studentId, terms, coveredByExitExam = false) =>
  http
    .post('/graduation-plan-submits', { studentId, terms, coveredByExitExam })
    .then((res) => res.data.data);

// PATCH /api/graduation-plan-decisions/:id { decision, responseNote } -> the decided plan (REQ-113, Coordinator)
// `decision` is 'accepted' or 'rejected' and `responseNote` is required for both. Accepting makes the plan final; a
// rejection sends it back to draft for its advisor, with the note in its history. The server answers 404 for an unknown
// plan, 409 when the plan is not submitted or (for an acceptance) the student already has an accepted plan, 400 for a
// missing note and 403 for a user who is not a Coordinator.
export const decideGraduationPlan = (id, { decision, responseNote }) =>
  http
    .patch(`/graduation-plan-decisions/${encodeURIComponent(id)}`, { decision, responseNote })
    .then((res) => res.data.data);

// POST /api/exit-exam-requests { studentId, courseCode, reason } -> the new request
//   { _id, student, advisor, courseCode, reason, status: 'pending', history } (REQ-108)
// `courseCode` is exactly ONE failed remaining course of the student. The server answers 400 when it is not one,
// 404 for an unknown student, 403 for a user who is not an advising student, and 409 when the student already has an
// approved exit exam or this advisor already has a pending request for the student. The Coordinator decides (REQ-109).
export const requestExitExam = (studentId, courseCode, reason) =>
  http.post('/exit-exam-requests', { studentId, courseCode, reason }).then((res) => res.data.data);

// PATCH /api/graduation-plan-updates/:id { terms } -> { plan, changed } (REQ-104)
// Replaces all the terms of a draft when something is new. `changed` is false when the same courses are in the same
// terms: nothing was saved. Like creating, courses may stay unassigned; the other checks (seasons, prerequisites,
// credit-hour limits) hold and the server answers 400 with every problem.
export const updateGraduationPlan = (id, terms, coveredByExitExam = false) =>
  http
    .patch(`/graduation-plan-updates/${encodeURIComponent(id)}`, { terms, coveredByExitExam })
    .then((res) => ({ plan: res.data.data, changed: res.data.meta?.changed ?? true }));
