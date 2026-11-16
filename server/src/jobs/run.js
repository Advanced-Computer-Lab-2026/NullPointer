import { connectDB, disconnectDB } from '../config/db.js';
import { runJobs } from './index.js';

try {
  await connectDB();
  // Prints what each job did (for REQ-118: who was emailed), and fails the command when a job failed.
  const outcomes = await runJobs();
  console.log(JSON.stringify(outcomes, null, 2));
  if (Object.values(outcomes).some((outcome) => outcome?.error)) process.exitCode = 1;
} catch (error) {
  console.error('Background jobs failed:', error.message);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
