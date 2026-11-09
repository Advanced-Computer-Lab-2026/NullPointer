// Evaluation database: drops the database in MONGODB_URI, builds the evaluation data, then checks it.
//   npm run seed:eval
// Safety: it refuses to run unless the database NAME contains "eval" (for example .../uss_eval?...), so the
// development database can never be wiped by mistake, and it never runs with NODE_ENV=production.
import mongoose from 'mongoose';
import { env } from '../../src/config/env.js';
import { connectDB, disconnectDB } from '../../src/config/db.js';
import { ROLES } from '../../src/config/constants.js';
import { steps } from './steps.js';
import {
  EVAL_DB_HINT,
  SHEET_COUNTS,
  administrator,
  advisingStudents,
  advisors,
  coordinator,
  normalStudents,
} from './data.js';
import User from '../../src/models/User.js';
import Course from '../../src/models/Course.js';
import Advisor from '../../src/models/Advisor.js';

if (env.nodeEnv === 'production') {
  console.error('Refusing to seed in production.');
  process.exit(1);
}

await connectDB();
const dbName = mongoose.connection.name;
if (!dbName.toLowerCase().includes(EVAL_DB_HINT)) {
  console.error(
    `Refusing to drop "${dbName}": the evaluation database name must contain "${EVAL_DB_HINT}".\n` +
      'Point MONGODB_URI at a separate database, for example .../uss_eval?retryWrites=true&w=majority',
  );
  await disconnectDB();
  process.exit(1);
}

console.log(`Dropping database "${dbName}" ...`);
await mongoose.connection.dropDatabase();
// Rebuild every unique index BEFORE inserting, so the seed hits the same rules as the app.
for (const name of mongoose.modelNames()) await mongoose.model(name).syncIndexes();

for (const [label, run] of steps) {
  process.stdout.write(`Seeding ${label} ... `);
  console.log(await run());
}

// The workbook's Evaluation DB sheet: the exact numbers must hold.
const counts = {
  administrators: await User.countDocuments({ role: ROLES.ADMINISTRATOR }),
  coordinators: await User.countDocuments({ role: ROLES.COORDINATOR }),
  advisors: await Advisor.countDocuments({ status: 'active' }),
  advisingStudents: await User.countDocuments({ role: ROLES.ADVISING_STUDENT }),
  electives: await Course.countDocuments({ type: 'elective' }),
};
const wrong = Object.entries(SHEET_COUNTS).filter(([key, expected]) => counts[key] !== expected);
if (wrong.length) {
  console.error(
    'Evaluation DB counts do not match the sheet:',
    wrong.map(([k, v]) => `${k} ${counts[k]} (expected ${v})`).join(', '),
  );
  await disconnectDB();
  process.exit(1);
}
console.log(
  '\nEvaluation DB sheet counts OK:',
  Object.entries(counts)
    .map(([k, v]) => `${v} ${k}`)
    .join(', '),
);

console.log(`\nLogins (password for every account: SEED_PASSWORD from server/.env)`);
const rows = [
  ['Administrator', administrator.email, ''],
  ['Coordinator', coordinator.email, ''],
  ...advisors.map((a) => ['Advisor', a.email, a.fullName]),
  ...normalStudents.map((s) => [
    'Normal student',
    s.email,
    `${s.major} ${s.currentSemester}, group ${s.groupNumber}${s.email.startsWith('khalid') ? ' (real inbox: OTP demo)' : ''}`,
  ]),
  ...advisingStudents.map((s) => [
    'Advising student',
    s.email,
    `${s.major} ${s.currentSemester}, ${s.workflow.replace('_', ' ')}${s.active ? '' : ', INACTIVE'}`,
  ]),
];
for (const [role, email, note] of rows)
  console.log(`  ${role.padEnd(17)} ${email.padEnd(40)} ${note}`);

await disconnectDB();
console.log('\nEvaluation seeding finished.');
