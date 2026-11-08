import { defineConfig } from 'vitest/config';

// Tests must behave the same on every machine, so these values win over whatever is in server/.env.
export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret',
      JWT_EXPIRES_IN: '1d',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/uss_test',
      CLIENT_URL: 'http://localhost:5173',
    },
  },
});
