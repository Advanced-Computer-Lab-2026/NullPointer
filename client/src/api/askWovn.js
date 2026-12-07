import http from './http';

export const askWovn = (question) =>
  http.post('/ask-wovn', { question }).then((res) => res.data.data);
