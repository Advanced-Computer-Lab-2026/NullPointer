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
