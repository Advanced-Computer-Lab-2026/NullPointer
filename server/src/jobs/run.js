import { connectDB, disconnectDB } from '../config/db.js';
import { runJobs } from './index.js';

try {
  await connectDB();
  await runJobs();
} catch (error) {
  console.error('Background jobs failed:', error.message);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
