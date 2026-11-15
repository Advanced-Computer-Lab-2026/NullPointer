import http from './http';

export const getGraduationReviews = (params) =>
  http.get('/graduation-reviews', { params }).then((res) => res.data.data);

export const getGraduationReview = (id) =>
  http.get(`/graduation-reviews/${id}`).then((res) => res.data.data.plan);