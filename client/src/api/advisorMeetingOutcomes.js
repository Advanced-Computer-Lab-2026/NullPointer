import http from './http';

// Advisor office hours, advisor side: the meetings list, attended / no-show and the note per meeting.

// Same values as ADVISOR_MEETING_STATUS and ADVISOR_MEETING_RULES.noteMaxLength on the server.
export const MEETING_STATUS = Object.freeze({
  BOOKED: 'booked',
  CANCELLED: 'cancelled',
  ATTENDED: 'attended',
  NO_SHOW: 'no_show',
});
export const NOTE_MAX_LENGTH = 500;

// GET /api/advisor-meetings?status=&when=upcoming|past&page= -> { items, meta }
export const listAdvisorMeetings = (params) =>
  http.get('/advisor-meetings', { params }).then((res) => res.data.data);

export const setMeetingOutcome = (id, status) =>
  http.patch(`/advisor-meetings/${id}/outcome`, { status }).then((res) => res.data.data);

// An empty note clears it.
export const saveMeetingNote = (id, note) =>
  http.patch(`/advisor-meetings/${id}/note`, { note }).then((res) => res.data.data);
