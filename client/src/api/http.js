import axios from 'axios';

export const TOKEN_KEY = 'uss_token';

// Every request to the backend goes through this axios instance.
// It adds the login token (JWT) stored under TOKEN_KEY to every request.
const http = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// If the server says the token is no longer valid, tell the app to log the user out (see AuthProvider).
http.interceptors.response.use(
  (res) => res,
  (error) => {
    const isLoginRequest = error.config?.url?.includes('/auth/login');
    if (error.response?.status === 401 && !isLoginRequest)
      window.dispatchEvent(new Event('auth:expired'));
    return Promise.reject(error);
  },
);

// Turns any error into a message that is safe to show the user.
export function getErrorMessage(error) {
  if (axios.isAxiosError(error)) return error.response?.data?.message ?? error.message;
  return 'Something went wrong';
}

export default http;
