import http from './http';

// DELETE /api/graduation-plan-deletes/:id -> { deleted: true } (REQ-105)
// Deletes a draft plan that the logged-in advisor created. The server answers 409 for a submitted plan and 404 for a
// plan that does not exist or belongs to another advisor.
export const deleteGraduationPlan = (id) =>
  http.delete(`/graduation-plan-deletes/${encodeURIComponent(id)}`).then((res) => res.data.data);
