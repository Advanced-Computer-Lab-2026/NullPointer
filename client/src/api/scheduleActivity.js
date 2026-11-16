import http from './http';

// Schedule activity history (REQ-123 to REQ-126), served at /api/schedule-activity. Coordinator and Administrator.

// GET -> { items, meta: { page, limit, total, pages }, student? }. params: student (a student's id), action
// ('processed' | 'reopened'), from, to (ISO date-times), q (student ID, staff name or GUC email), page, limit
// (all optional, they combine)
export const listScheduleActivity = (params = {}) =>
  http.get('/schedule-activity', { params }).then((res) => res.data.data);

// GET /schedule-activity/export -> CSV of every entry matching the filters (REQ-126). params: the same filters as the
// list (student, action, from, to, q) without page or limit. Resolves with { blob, fileName }.
export async function exportScheduleActivity(params = {}) {
  try {
    const res = await http.get('/schedule-activity/export', { params, responseType: 'blob' });
    const header = res.headers['content-disposition'] ?? '';
    const fileName = /filename="([^"]+)"/.exec(header)?.[1] ?? 'schedule-activity.csv';
    return { blob: res.data, fileName };
  } catch (error) {
    // With responseType 'blob' an error message from the server also arrives as a Blob.
    // Turn it back into JSON so getErrorMessage() can show the server's message.
    if (error.response?.data instanceof Blob) {
      try {
        error.response.data = JSON.parse(await error.response.data.text());
      } catch {
        // not JSON: keep the original error
      }
    }
    throw error;
  }
}
