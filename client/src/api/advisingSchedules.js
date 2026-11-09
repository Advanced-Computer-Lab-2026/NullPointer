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

// REQ-083: POST with { termId, courses: [{ courseId, hours, isRepeated }], requestedHours }
// -> requests extra credit hours for an advising student
export const requestExtraCredit = (studentId, body) =>
  http.post(`${studentPath(studentId)}/extra-credit`, body).then((res) => res.data.data);

// REQ-084: GET -> every extra-hours request with student, advisor, courses, cost, eligibility,
// decision and settlement (Coordinator). params: { termId, studentId (REQ-085: full or part of an ID),
// advisorId, decision, settlementOption, settlementStatus (REQ-086 filters) }
export const listExtraCreditRequests = (params = {}) =>
  http
    .get('/advising-schedules/extra-credit-requests', { params })
    .then((res) => res.data.data);
// REQ-087: POST with { decision: 'approved' | 'rejected', note } -> the Coordinator's decision on one
// extra-hours request; returns { id, decision, settlement }
export const decideExtraCreditRequest = (requestId, body) =>
  http
    .post(`/advising-schedules/extra-credit-requests/${encodeURIComponent(requestId)}/decision`, body)
    .then((res) => res.data.data);

// REQ-095: GET -> one extra-hours request with its status and decision history
// (history: [{ status, at, by: { fullName, role } | null, note }], oldest first). Coordinator: any request;
// Advisor: their students' requests; advising student: their own.
export const getExtraCreditRequest = (requestId) =>
  http
    .get(`/advising-schedules/extra-credit-requests/${encodeURIComponent(requestId)}`)
    .then((res) => res.data.data);

// REQ-096: POST -> the Advisor withdraws a pending extra-hours request; returns { id, decision, settlement }
export const withdrawExtraCreditRequest = (requestId) =>
  http
    .post(`/advising-schedules/extra-credit-requests/${encodeURIComponent(requestId)}/withdraw`, {})
    .then((res) => res.data.data);
