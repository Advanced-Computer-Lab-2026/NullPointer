import mongoose from 'mongoose';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import { hashPassword } from '../src/utils/password.js';

// Create a synthetic browser-only test account; retain it and all browser-created offerings.
await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 });
const email = 'req022-browser-qa-20261004@guc.edu.eg';
if (!await User.findOne({ email })) {
  await User.create({ email, fullName: 'REQ022 Browser QA', role: 'administrator',
    passwordHash: await hashPassword('REQ022BrowserQA2026!') });
}
// Expose only readiness, never tokens or connection settings.
const server = app.listen(5000, '127.0.0.1', () => console.log('REQ022 browser QA backend ready'));
// Close only network connections on shutdown; no test records are removed.
async function shutdown() { server.close(); await mongoose.disconnect(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
