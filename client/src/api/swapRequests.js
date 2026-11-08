import http from './http';

// GET /api/swap-requests/current?term=<id> -> { term, deadlinePassed, request } (REQ-035)
export const getCurrentSwapRequest = (term) =>
  http.get('/swap-requests/current', { params: { term } }).then((res) => res.data.data);

// POST /api/swap-requests/:id/withdraw -> { _id, status }: withdraw my own open request (REQ-039)
export const withdrawSwapRequest = (id) =>
  http.post(`/swap-requests/${id}/withdraw`).then((res) => res.data.data);

// POST /api/swap-requests { term, desiredGroups } -> the new open swap request (REQ-035)
export const createSwapRequest = (body) =>
  http.post('/swap-requests', body).then((res) => res.data.data);
