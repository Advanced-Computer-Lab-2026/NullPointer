import app from './app.js';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { startJobs } from './jobs/index.js';

try {
  await connectDB();
  app.listen(env.port, () => console.log(`API running on http://localhost:${env.port}`));
  startJobs();
} catch (err) {
  console.error('Failed to start server:', err.message);
  process.exit(1);
}
