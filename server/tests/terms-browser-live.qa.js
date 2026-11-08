import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';

const qaDatabase = `uss_tbqa_${Date.now()}_${process.pid}`;
await mongoose.connect(env.mongoUri, { dbName: qaDatabase, serverSelectionTimeoutMS: 12000 });
await Promise.all([User.init(), Term.init()]);
const admin = await User.create({
  email: 'terms.browser.qa@guc.edu.eg',
  fullName: 'Academic Term Browser QA',
  role: 'administrator',
  isActive: true,
  passwordHash: await bcrypt.hash('QaOnly123!', 10),
});
const advisor = await User.create({
  email: 'terms.advisor.qa@guc.edu.eg',
  fullName: 'Academic Term Advisor QA',
  role: 'advisor',
  isActive: true,
  passwordHash: await bcrypt.hash('QaOnly123!', 10),
});
// Serve real application and real Atlas persistence for the isolated browser workflow.
const server = app.listen(5000, '127.0.0.1', function announceLiveBrowserServer() {
  console.log(
    `Live term browser QA database=${qaDatabase}; retained users=${admin._id},${advisor._id}`,
  );
});
// Stop the local listener and connection while preserving every database record.
async function stopLiveBrowserServer() {
  server.close();
  await mongoose.disconnect();
  process.exit(0);
}
process.on('SIGINT', stopLiveBrowserServer);
process.on('SIGTERM', stopLiveBrowserServer);
