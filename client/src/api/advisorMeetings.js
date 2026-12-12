import http from './http';

// Advisor office hours and booking. Owner: Omar Ahmed.

// Advisor: GET /api/advisor-availability -> { windows: [{ date, day, startTime, endTime }], slotMinutes, updatedAt },
// only the windows that have not started yet
export const getMyAvailability = () =>
  http.get('/advisor-availability').then((res) => res.data.data);

// Advisor: PUT /api/advisor-availability { windows: [{ date, startTime, endTime }] } replaces every window and
// returns the same shape as above.
export const saveMyAvailability = (windows) =>
  http.put('/advisor-availability', { windows }).then((res) => res.data.data);

// Advising student: GET /api/my-advisor-meetings/slots -> { advisor, upcoming, canBook, blockedReason,
// slotMinutes, bookingWindowDays, changeCutoffHours, days: [{ date, day, slots: [{ startAt, endAt, time }] }] }
export const getMySlots = () => http.get('/my-advisor-meetings/slots').then((res) => res.data.data);

// Advising student: GET /api/my-advisor-meetings?page= -> { items, meta }, the latest start first.
export const listMyMeetings = (params) =>
  http.get('/my-advisor-meetings', { params }).then((res) => res.data.data);

export const bookMeeting = (startAt) =>
  http.post('/my-advisor-meetings', { startAt }).then((res) => res.data.data);

export const cancelMeeting = (id, reason) =>
  http.post(`/my-advisor-meetings/${id}/cancel`, { reason }).then((res) => res.data.data);

export const rescheduleMeeting = (id, startAt) =>
  http.post(`/my-advisor-meetings/${id}/reschedule`, { startAt }).then((res) => res.data.data);
