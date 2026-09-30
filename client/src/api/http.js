import axios from 'axios';

export const TOKEN_KEY = 'uss_token';

// Every request to the backend goes through this axios instance.
// It adds the login token (JWT) automatically once the login feature stores it under TOKEN_KEY.
const http = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Turns any error into a message that is safe to show the user.
export function getErrorMessage(error) {
  if (axios.isAxiosError(error)) return error.response?.data?.message ?? error.message;
  return 'Something went wrong';
}

export default http;
