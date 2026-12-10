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
  evalTerm,
  normalStudents,
  pendingAdvisor,
  swapMarketCast,
} from './data.js';
import User from '../../src/models/User.js';
import Course from '../../src/models/Course.js';
import Advisor from '../../src/models/Advisor.js';
import Student from '../../src/models/Student.js';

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

const when = (date) =>
  date.toLocaleString('en-GB', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
console.log(
  `\n${evalTerm.season} ${evalTerm.academicYear}: advising deadline ${when(evalTerm.advisingDeadline)}, swap deadline ${when(evalTerm.swapDeadline)} (Cairo time).` +
    '\nBoth are counted from now. Run this seed again on the evaluation day so they are still ahead.',
);

// The workflow status the app derived for each student, read back from the database.
const statusOf = new Map();
for (const student of await Student.find({}, 'studentId workflowStatus').lean()) {
  statusOf.set(student.studentId, student.workflowStatus ?? 'no schedule yet');
}

console.log(`\nLogins (password for every account: SEED_PASSWORD from server/.env)`);
const rows = [
  ['Administrator', administrator.email, administrator.fullName],
  ['Coordinator', coordinator.email, coordinator.fullName],
  ...advisors.map((a) => ['Advisor', a.email, a.fullName]),
  [
    'Advisor account',
    pendingAdvisor.email,
    `${pendingAdvisor.fullName}: NOT in the advising system yet (REQ-011/013, real inbox)`,
  ],
  ...normalStudents.map((s) => [
    'Normal student',
    s.email,
    `${s.major} ${s.currentSemester}, ${statusOf.get(s.studentId)}`,
  ]),
  ...advisingStudents.map((s) => [
    'Advising student',
    s.email,
    `${s.major} ${s.currentSemester}, ${s.active ? statusOf.get(s.studentId) : 'INACTIVE'}`,
  ]),
];
for (const [role, email, note] of rows)
  console.log(`  ${role.padEnd(17)} ${email.padEnd(40)} ${note}`);

console.log('\nWhat each advising student is for:');
for (const s of advisingStudents)
  console.log(`  ${s.fullName.padEnd(14)} ${s.studentId}  ${s.story}`);

console.log(
  '\nSwap marketplace (Sprint 3), CS 7 groups 1, 2 and 4. Live demo in this order: Rawan, Nada, then the pairs:',
);
for (const s of normalStudents.filter((x) => x.market))
  console.log(
    `  ${s.fullName.padEnd(14)} group ${s.groupNumber}  ${swapMarketCast[s.market].story}`,
  );

await disconnectDB();
console.log('\nEvaluation seeding finished.');
