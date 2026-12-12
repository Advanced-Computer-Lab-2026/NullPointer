import http from './http';

// Advisor office hours: meeting load per advisor, for the Coordinator.

// GET /api/advisor-meeting-load?from=&to=&page= -> { items, meta }, by advisor name.
export const getAdvisorMeetingLoad = (params) =>
  http.get('/advisor-meeting-load', { params }).then((res) => res.data.data);
