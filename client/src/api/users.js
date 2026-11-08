import http from './http';

// GET /api/users?search=&role=&status=&page=&limit= -> { items, meta } (administrator only, REQ-010)
export const getUsers = ({ page = 1, limit = 10, search, role, status } = {}) =>
  http
    .get('/users', {
      params: {
        page,
        limit,
        search: search || undefined,
        role: role || undefined,
        status: status || undefined,
      },
    })
    .then((res) => ({ items: res.data.data, meta: res.data.meta }));

// PATCH /api/users/:id/status -> the updated account (REQ-010)
export const setUserStatus = (id, isActive) =>
  http.patch(`/users/${id}/status`, { isActive }).then((res) => res.data.data);
