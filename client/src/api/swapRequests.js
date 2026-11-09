import http from './http';

// GET /api/swap-requests/current?term=<id> -> { term, deadlinePassed, request } (REQ-035)
export const getCurrentSwapRequest = (term) =>
  http.get('/swap-requests/current', { params: { term } }).then((res) => res.data.data);

// GET /api/swap-requests?page=<n> -> { items, meta }: my submitted and completed swap requests (REQ-038)
export const listMySwapRequests = ({ page }) =>
  http.get('/swap-requests', { params: { page } }).then((res) => res.data.data);

// POST /api/swap-requests { term, desiredGroups } -> the new open swap request (REQ-035)
export const createSwapRequest = (body) =>
  http.post('/swap-requests', body).then((res) => res.data.data);
