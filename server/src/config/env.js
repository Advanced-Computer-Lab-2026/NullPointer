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
  aiUrl: process.env.AI_URL || 'http://127.0.0.1:8001',
  mongoUri:
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    (isTest ? 'mongodb://127.0.0.1:27017/uss_test' : undefined),
  jwtSecret: required('JWT_SECRET', 'test-secret'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  seedPassword: process.env.SEED_PASSWORD || 'Password123!',
  // REQ-116: Google Calendar OAuth client. Optional: without it the server runs and calendar sync says it is not set up.
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri:
      process.env.GOOGLE_REDIRECT_URI ||
      `${process.env.CLIENT_URL || 'http://localhost:5173'}/my-schedule`,
  },
  // REQ-091, 093: Stripe card payments (sandbox). Optional: without it the server runs and card payment says it is not
  // set up. Never log this key.
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
  },
};

// True when the Google Calendar OAuth client is filled in (REQ-116).
export const isGoogleCalendarConfigured = () =>
  Boolean(env.google.clientId && env.google.clientSecret && env.google.redirectUri);

// True when a Stripe TEST key is filled in (REQ-091: "The gateway is a sandbox"). A live key (sk_live_) is refused.
export const isStripeConfigured = () => /^(sk|rk)_test_/.test(env.stripe.secretKey);
