import http from './http';

// Final exam timetable (Sprint 3), served at /api/exam-schedules (Coordinator) and /api/my-exams (students).

// GET /exam-schedules?term= -> { term, defaults, schedule: null | schedule }. Without a term the server picks the
// current one.
export const getExamSchedule = (params = {}) =>
  http.get('/exam-schedules', { params }).then((res) => res.data.data);

// GET /exam-schedules/terms -> [{ id, academicYear, season, teachingEnd, termEnd, examStatus }], newest first
export const getExamTerms = () => http.get('/exam-schedules/terms').then((res) => res.data.data);

// POST /exam-schedules/generate { term, startDate, endDate, excludedWeekdays, excludedDates, periods,
// seatsPerPeriod } -> schedule. 409 when the timetable is published, 400 with field errors.
export const generateExamSchedule = (body) =>
  http.post('/exam-schedules/generate', body).then((res) => res.data.data);

// PATCH /exam-schedules/:id/exams/:examId { date, period, locked } -> schedule
export const moveExam = (scheduleId, examId, body) =>
  http
    .patch(`/exam-schedules/${encodeURIComponent(scheduleId)}/exams/${encodeURIComponent(examId)}`, body)
    .then((res) => res.data.data);

// POST /exam-schedules/:id/publish { acceptClashes? } -> schedule. 409 when there are clashes and acceptClashes is
// not set.
export const publishExamSchedule = (scheduleId, body = {}) =>
  http.post(`/exam-schedules/${encodeURIComponent(scheduleId)}/publish`, body).then((res) => res.data.data);

// POST /exam-schedules/:id/unpublish -> schedule
export const unpublishExamSchedule = (scheduleId) =>
  http.post(`/exam-schedules/${encodeURIComponent(scheduleId)}/unpublish`).then((res) => res.data.data);

// GET /exam-schedules/:id/conflicts?type=clash|sameDay|backToBack&page&limit -> { items, meta }
export const listExamConflicts = (scheduleId, params = {}) =>
  http
    .get(`/exam-schedules/${encodeURIComponent(scheduleId)}/conflicts`, { params })
    .then((res) => res.data.data);

// GET /exam-schedules/:id/export -> CSV. Resolves with { blob, fileName }.
export async function exportExamSchedule(scheduleId) {
  try {
    const res = await http.get(`/exam-schedules/${encodeURIComponent(scheduleId)}/export`, {
      responseType: 'blob',
    });
    const header = res.headers?.['content-disposition'] ?? '';
    const fileName = /filename="([^"]+)"/.exec(header)?.[1] ?? 'exam-timetable.csv';
    return { blob: res.data, fileName };
  } catch (error) {
    // With responseType 'blob' an error message from the server also arrives as a Blob: turn it back into JSON so
    // getErrorMessage() can show it.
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

// GET /my-exams?term= -> { published, term, exams: [{ courseCode, courseName, date, startTime, endTime }] }
export const getMyExams = (params = {}) => http.get('/my-exams', { params }).then((res) => res.data.data);
