import http from './http';

export const getMyGraduationPlan = () => http.get('/my-graduation-plan').then((res) => res.data.data.plan);
