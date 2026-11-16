import http from './http';

const studentPath = (studentId) => `/advising-schedules/students/${encodeURIComponent(studentId)}`;

// REQ-062: GET -> { student, term, isOpen, preferences, disclaimer, schedule } before creating a draft
export const getDraftSetup = (studentId) =>
  http.get(studentPath(studentId)).then((res) => res.data.data);

// REQ-062: POST -> creates the open draft for the term being advised; same shape as above
export const createDraft = (studentId) =>
  http.post(studentPath(studentId), {}).then((res) => res.data.data);

// REQ-074: GET -> the saved draft { schedule: { entries, version, isEditable }, days, registered, offerings }
export const getDraft = (studentId) =>
  http.get(`${studentPath(studentId)}/draft`).then((res) => res.data.data);

// REQ-074: PUT with { termId, entries, version } -> saves the draft as it is now (it may be incomplete)
export const saveDraft = (studentId, body) =>
  http.put(`${studentPath(studentId)}/draft`, body).then((res) => res.data.data);

// REQ-080: POST with { termId, version } -> marks the saved draft Ready for Student Review; same shape as getDraft
export const markReady = (studentId, body) =>
  http.post(`${studentPath(studentId)}/draft/ready`, body).then((res) => res.data.data);

// REQ-081: POST with { termId, version } -> processes (finalizes) a reviewed schedule; same shape as getDraft
export const processSchedule = (studentId, body) =>
  http.post(`${studentPath(studentId)}/draft/process`, body).then((res) => res.data.data);

// REQ-075: GET -> { offering, needs, slots: [{ id, type, groupNumber, day, startTime, endTime, room, maxCapacity,
// remainingCapacity, isFull, isAssigned, week }] } for one course of the draft's term, read fresh
export const getOfferingSlots = (studentId, offeringId) =>
  http
    .get(`${studentPath(studentId)}/draft/offerings/${encodeURIComponent(offeringId)}`)
    .then((res) => res.data.data);

// REQ-079: GET -> { canMarkReady, canProcess, issues: [{ code, message }], checkedAt } for the saved schedule
export const getValidation = (studentId) =>
  http.get(`${studentPath(studentId)}/draft/validation`).then((res) => res.data.data);

// REQ-082: POST with { termId, version, reason } -> reopens a processed schedule (back to draft); same shape as getDraft
export const reopenSchedule = (studentId, body) =>
  http.post(`${studentPath(studentId)}/draft/reopen`, body).then((res) => res.data.data);
