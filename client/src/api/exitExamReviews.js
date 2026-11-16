import http from './http';

// REQ-109 (Coordinator): GET /api/exit-exam-reviews?status=&page=&limit= -> { items, meta: { page, limit, total, pages } }
// The requests the advisors sent (REQ-108), PENDING first and then the decided ones, newest first inside each group.
// `status` (pending, approved or rejected) is optional. An item: { id, status, courseCode, reason, responseNote,
// decidedAt, decidedBy: { id, fullName } | null, createdAt, student: { id, studentId, fullName },
// advisor: { id, fullName } }
export const listExitExamReviews = (params = {}) =>
  http.get('/exit-exam-reviews', { params }).then((res) => res.data.data);

// REQ-109 (Coordinator): PATCH /api/exit-exam-reviews/:id { decision, responseNote } -> the decided request
// `decision` is 'approved' or 'rejected' and `responseNote` is required for both. The server answers 404 for an unknown
// request, 409 when it was already decided or (for an approval) the student already has an approved exit exam, and
// 400 for a missing note. A decision is final.
export const decideExitExamReview = (id, { decision, responseNote }) =>
  http
    .patch(`/exit-exam-reviews/${encodeURIComponent(id)}`, { decision, responseNote })
    .then((res) => res.data.data);
