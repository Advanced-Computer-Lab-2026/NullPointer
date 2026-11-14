import http from './http';

// Pending-work dashboard (REQ-122), served at /api/dashboard. Coordinator only.

// GET -> { totals: { students, blocked, awaitingAction, completedSwaps }, byStudentType, byRequestType, byAdvisor }
export const getPendingWorkSummary = () => http.get('/dashboard/pending-work').then((res) => res.data.data);

// GET -> { items, meta: { page, limit, total, pages } }. params: studentType, workflowStatus, blockingStep,
// requestType, advisor (a user id or 'none'), page, limit (all optional, they combine)
export const listPendingWorkStudents = (params = {}) =>
  http.get('/dashboard/pending-work/students', { params }).then((res) => res.data.data);
