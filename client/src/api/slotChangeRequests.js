import http from './http';

// GET /api/slot-change-requests/options -> { schedule, term, canRequest, reason, slots } (REQ-040)
export const getSlotChangeOptions = () =>
  http.get('/slot-change-requests/options').then((res) => res.data.data);

// GET /api/slot-change-requests?page=<n> -> { items, meta }: my requests and their responses (REQ-041)
export const listMySlotChangeRequests = ({ page }) =>
  http.get('/slot-change-requests', { params: { page } }).then((res) => res.data.data);

// POST /api/slot-change-requests { offeringId, slotId, preferenceNote } -> the new pending request (REQ-040)
export const createSlotChangeRequest = (body) =>
  http.post('/slot-change-requests', body).then((res) => res.data.data);

// POST /api/slot-change-requests/:id/withdraw -> { _id, status }: withdraw my pending request (REQ-042)
export const withdrawSlotChangeRequest = (id) =>
  http.post(`/slot-change-requests/${id}/withdraw`).then((res) => res.data.data);
