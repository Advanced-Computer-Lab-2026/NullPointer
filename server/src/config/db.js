import mongoose from 'mongoose';
import { env } from './env.js';

// The pool keeps a few connections open (minPoolSize), so requests do not wait to open one; maxPoolSize caps it.
export async function connectDB() {
  await mongoose.connect(env.mongoUri, {
    minPoolSize: env.mongoPool.minPoolSize,
    maxPoolSize: env.mongoPool.maxPoolSize,
    maxIdleTimeMS: 60000,
  });
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
