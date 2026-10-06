import http from './http';

const studentPath = (studentId) => `/advising-schedules/students/${encodeURIComponent(studentId)}`;

// REQ-062: GET -> { student, term, isOpen, preferences, disclaimer, schedule } before creating a draft
export const getDraftSetup = (studentId) =>
  http.get(studentPath(studentId)).then((res) => res.data.data);

// REQ-062: POST -> creates the open draft for the term being advised; same shape as above
export const createDraft = (studentId) =>
  http.post(studentPath(studentId), {}).then((res) => res.data.data);
