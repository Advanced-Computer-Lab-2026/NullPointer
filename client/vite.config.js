import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// In development, requests to /api are forwarded to the Express server, so no CORS setup is needed.
// If your server runs on another port, set VITE_PROXY_TARGET in client/.env (see client/.env.example).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const proxyTarget = env.VITE_PROXY_TARGET || 'http://localhost:5000';

  return {
    plugins: [react()],
    server: { port: 5173, proxy: { '/api': proxyTarget } },
  };
});