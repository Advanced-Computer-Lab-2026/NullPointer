import http from './http';

// GET /api/courses?page=1&limit=20 -> { courses, meta: { page, limit, total, pages } }
export const getCourses = ({ page = 1, limit = 20 } = {}) =>
  http
    .get('/courses', { params: { page, limit } })
    .then((res) => ({ courses: res.data.data, meta: res.data.meta }));

// GET /api/courses/:id -> one course
export const getCourse = (id) => http.get(`/courses/${id}`).then((res) => res.data.data);

// POST /api/courses -> the created course (REQ-18)
export const createCourse = (body) => http.post('/courses', body).then((res) => res.data.data);

// PATCH /api/courses/:id -> the updated course; send only the fields that changed (REQ-20)
export const updateCourse = (id, changes) =>
  http.patch(`/courses/${id}`, changes).then((res) => res.data.data);

// DELETE /api/courses/:id -> { _id, code, name, removedFromPrerequisites } (REQ-21)
export const deleteCourse = (id) => http.delete(`/courses/${id}`).then((res) => res.data.data);

// POST /api/courses/import (multipart, field "file") -> { created, updated, total } (REQ-128)
// The Content-Type is not set by hand: the browser adds it, with the multipart boundary.
// A 400 keeps response.data.details ([{ path: 'row 3: creditHours', message }]) on the error for the dialog.
export const importCourses = (file) => {
  const body = new FormData();
  body.append('file', file);
  return http.post('/courses/import', body).then((res) => res.data.data);
};

const ALL_COURSES_PAGE_SIZE = 200;

// Every course in the catalogue: page 1 tells how many pages there are, then the rest are fetched one after another.
// If any request fails the error is thrown, so a partial list is never returned.
export async function getAllCourses() {
  const first = await getCourses({ page: 1, limit: ALL_COURSES_PAGE_SIZE });
  const courses = [...first.courses];
  for (let page = 2; page <= first.meta.pages; page += 1) {
    const next = await getCourses({ page, limit: ALL_COURSES_PAGE_SIZE });
    courses.push(...next.courses);
  }
  return courses;
}
