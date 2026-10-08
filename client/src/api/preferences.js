import http from './http';

// REQ-057: GET /api/preferences/me -> { term, isOpen, submitted, preferences, disclaimer }
export const getMyPreferences = () => http.get('/preferences/me').then((res) => res.data.data);

// REQ-057: PUT /api/preferences/me with { items, note } -> the saved preferences (same shape as above)
export const saveMyPreferences = (body) =>
  http.put('/preferences/me', body).then((res) => res.data.data);
