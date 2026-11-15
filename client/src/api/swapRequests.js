import http from './http';

// GET /api/swap-requests/current?term=<id> -> { term, deadlinePassed, request } (REQ-035)
export const getCurrentSwapRequest = (term) =>
  http.get('/swap-requests/current', { params: { term } }).then((res) => res.data.data);

// GET /api/swap-requests?page=<n> -> { items, meta }: my submitted and completed swap requests (REQ-038)
export const listMySwapRequests = ({ page }) =>
  http.get('/swap-requests', { params: { page } }).then((res) => res.data.data);

// POST /api/swap-requests/:id/withdraw -> { _id, status }: withdraw my own open request (REQ-039)
export const withdrawSwapRequest = (id) =>
  http.post(`/swap-requests/${id}/withdraw`).then((res) => res.data.data);

// GET /api/swap-requests/eligible?term=<id>&page=<n> -> { items, meta }: open requests I may complete (REQ-036)
export const listEligibleSwapRequests = ({ term, page }) =>
  http.get('/swap-requests/eligible', { params: { term, page } }).then((res) => res.data.data);

// POST /api/swap-requests/:id/complete -> { _id, status, newGroup }: take the request and swap groups (REQ-037)
export const completeSwapRequest = (id) =>
  http.post(`/swap-requests/${id}/complete`).then((res) => res.data.data);

// POST /api/swap-requests { term, desiredGroups } -> the new open swap request (REQ-035)
export const createSwapRequest = (body) =>
  http.post('/swap-requests', body).then((res) => res.data.data);
