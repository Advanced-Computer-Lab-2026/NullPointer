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
  agentDemoStudents,
  advisors,
  coordinator,
  evalTerm,
  normalStudents,
  DOUBLE_SWITCH_GROUPS,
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
  // the sheet's 10; the schedule-agent demo students (Sprint 3) come on top
  advisingStudents:
    (await User.countDocuments({ role: ROLES.ADVISING_STUDENT })) - agentDemoStudents.length,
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

// Searching and pending marketplace students (not the demo students or the history pairs).
const isCrowd = (s) => ['searching', 'pending'].includes(swapMarketCast[s.market]?.state);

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
  // The marketplace crowd is listed in the demo guide at the end instead.
  ...normalStudents
    .filter((s) => !isCrowd(s))
    .map((s) => [
      'Normal student',
      s.email,
      `${s.major} ${s.currentSemester}, ${statusOf.get(s.studentId)}`,
    ]),
  ...[...advisingStudents, ...agentDemoStudents].map((s) => [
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
  `\nSchedule agent (Sprint 3): log in as ${advisors[0].fullName} (${advisors[0].email}), open each student's draft and let the agent build it. None has a draft yet.`,
);
for (const s of agentDemoStudents)
  console.log(`  ${s.fullName.padEnd(14)} ${s.studentId}  ${s.story.replace(/^Agent: /, '')}`);

const castOf = (market) => normalStudents.find((s) => s.market === market);
const login = (market) => `${castOf(market).fullName} (${castOf(market).email})`;
console.log(
  `\nSwap marketplace (Sprint 3): CS 7 has 20 groups with the same courses; ${
    Object.values(swapMarketCast).filter((c) => c.state === 'searching').length
  } students are searching and 2 matches are pending.`,
);
console.log(
  `  Double switch: log in as ${login('demo')}, join and put any of groups 2, 4 to 12 first.`,
);
console.log(
  "    One partner is confirmed automatically; confirm, then log in as that group's searcher and confirm:",
);
for (const group of DOUBLE_SWITCH_GROUPS)
  console.log(`      group ${String(group).padEnd(3)} ${login(`via-${group}`)}`);
console.log(
  `  Auto swap: log in as ${login('auto')}, join wanting any of groups 13 to 21 with Auto switch on: moved at once.`,
);
console.log(`  Spare (second run, or decline a match): ${login('spare')}`);
console.log(
  '  Already there: a direct swap 20 <-> 21 waiting on one student, a double switch 18 -> 19 -> 20, and a completed and a declined match from two days ago. Matches expire after 24 hours: seed on the day of the demo.',
);

await disconnectDB();
console.log('\nEvaluation seeding finished.');
