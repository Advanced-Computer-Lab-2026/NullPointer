import http from './http';

// POST /api/auth/login -> { token, user }
export const loginRequest = (email, password) =>
  http.post('/auth/login', { email, password }).then((res) => res.data.data);

// GET /api/auth/me -> the logged-in user
export const fetchMe = () => http.get('/auth/me').then((res) => res.data.data.user);

// POST /api/auth/logout -> revokes the token that is sent with the request (REQ-003)
export const logoutRequest = () => http.post('/auth/logout');
