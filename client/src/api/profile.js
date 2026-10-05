import http from './http';

// GET /api/profile -> the logged-in user's own profile (REQ-004)
export const getMyProfile = () => http.get('/profile').then((res) => res.data.data);
