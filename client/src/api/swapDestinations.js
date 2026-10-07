import http from './http';

// GET /api/swap-destinations/terms -> terms where the student has a schedule (REQ-034)
export const getSwapTerms = () => http.get('/swap-destinations/terms').then((res) => res.data.data);

// GET /api/swap-destinations?term=<id> -> { term, currentGroup, destinations } (REQ-034)
export const getSwapDestinations = (term) =>
  http.get('/swap-destinations', { params: { term } }).then((res) => res.data.data);
