// Runs every seeds/NN-name.seed.js in filename order. Each file exports `default async function seed() {}`.
//   npm run seed         adds data (seed files must be safe to run twice: create only what is missing)
//   npm run seed:reset   DROPS the whole database in MONGODB_URI first, then seeds
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';

const dir = path.dirname(fileURLToPath(import.meta.url));

if (env.nodeEnv === 'production') {
  console.error('Refusing to seed in production.');
  process.exit(1);
}

await connectDB();
if (process.argv.includes('--reset')) {
  console.log(`Dropping database "${mongoose.connection.name}" ...`);
  await mongoose.connection.dropDatabase();
}

const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.seed.js'))
  .sort();
for (const file of files) {
  const { default: seed } = await import(pathToFileURL(path.join(dir, file)).href);
  console.log(`Seeding ${file} ...`);
  await seed();
}
await disconnectDB();
console.log('Seeding finished.');
