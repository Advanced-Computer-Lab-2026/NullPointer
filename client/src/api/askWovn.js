import http from './http';

export const askWovn = (question, history = []) =>
  http.post('/ask-wovn', { question, history }).then((res) => res.data.data);

export const confirmAskWovn = (token) =>
  http.post('/ask-wovn/confirm', { token }).then((res) => res.data.data);
