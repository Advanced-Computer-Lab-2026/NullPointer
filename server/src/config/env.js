import 'dotenv/config';

const isTest = process.env.NODE_ENV === 'test';

function required(key, testFallback) {
  const value = process.env[key] ?? (isTest ? testFallback : undefined);
  if (value === undefined || value === '') {
    throw new Error(
      `Missing environment variable ${key}. Copy server/.env.example to server/.env and fill it in.`,
    );
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isTest,
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongoUri:
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    (isTest ? 'mongodb://127.0.0.1:27017/uss_test' : undefined),
  jwtSecret: required('JWT_SECRET', 'test-secret'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  seedPassword: process.env.SEED_PASSWORD || 'Password123!',
};
