import http from './http';

// REQ-031: GET /api/schedules/me -> my current weekly schedule (days, daysOff, summary, status, ...)
export const getMySchedule = () => http.get('/schedules/me').then((res) => res.data.data);

// REQ-032: GET /api/schedules/me/courses -> { courses, courseCount, totalCreditHours, ... }
export const getMyCourses = () => http.get('/schedules/me/courses').then((res) => res.data.data);

// REQ-033: GET /api/schedules/me/courses/:offeringId -> { course: { lectures, tutorials, labs, ... } }
export const getMyCourse = (offeringId) =>
  http.get(`/schedules/me/courses/${offeringId}`).then((res) => res.data.data);

// REQ-031: GET /api/schedules/students/:studentId -> a student's weekly schedule (advisor, coordinator, admin)
export const getStudentSchedule = (studentId) =>
  http.get(`/schedules/students/${encodeURIComponent(studentId)}`).then((res) => res.data.data);

// REQ-049: GET /api/schedules/me/pdf -> my PROCESSED schedule as a PDF file.
// disposition 'attachment' downloads it, 'inline' is used for printing. Resolves with { blob, fileName }.
export async function getMySchedulePdf(disposition = 'attachment') {
  try {
    const res = await http.get('/schedules/me/pdf', {
      params: { disposition },
      responseType: 'blob',
    });
    const header = res.headers['content-disposition'] ?? '';
    const fileName = /filename="([^"]+)"/.exec(header)?.[1] ?? 'schedule.pdf';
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
