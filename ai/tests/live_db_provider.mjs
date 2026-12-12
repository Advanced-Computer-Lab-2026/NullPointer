// Opt-in read-only check: demo account, database schedule, Node gateway, Python, provider.
import { createRequire } from 'node:module';

import app from '../../server/src/app.js';
import { env } from '../../server/src/config/env.js';
import User from '../../server/src/models/User.js';
import { getMyWeeklySchedule } from '../../server/src/services/schedule.service.js';
import { signToken } from '../../server/src/utils/jwt.js';

const requireServer = createRequire(new URL('../../server/package.json', import.meta.url));
const mongoose = requireServer('mongoose');
const request = requireServer('supertest');

async function findVisibleStudent(role) {
  const users = await User.find({ role, isActive: true }).limit(30);
  for (const user of users) {
    try {
      const schedule = await getMyWeeklySchedule(user);
      if (schedule) return user;
    } catch (error) {
      if (error.statusCode !== 404) throw error;
    }
  }
  throw new Error(`No ${role} with a visible schedule in the first 30 active accounts`);
}

async function checkRole(role, tool, source, question) {
  const user =
    tool === 'my_schedule'
      ? await findVisibleStudent(role)
      : await User.findOne({ role, isActive: true });
  if (!user) throw new Error(`No active ${role} account in the demo database`);
  const response = await request(app)
    .post('/api/ask-wovn')
    .set('Authorization', `Bearer ${signToken(user)}`)
    .send({ question });
  if (response.status !== 200 || !response.body.data?.sources?.includes(source)) {
    throw new Error(`${role}/${tool} failed: HTTP ${response.status}`);
  }
  if (!response.body.data.answer?.includes(`(${source})`)) {
    throw new Error(`${role}/${tool} omitted the fixed source link`);
  }
  console.log(`${role}/${tool}: passed`);
}

const cases = [
  [
    'normal_student',
    'my_schedule',
    '/my-schedule',
    'Use my_schedule to answer: when is my next lab and where?',
  ],
  [
    'normal_student',
    'my_notifications',
    '/?notifications=open',
    'Use my_notifications to summarize my recent notifications.',
  ],
  [
    'advising_student',
    'my_schedule',
    '/my-schedule',
    'Use my_schedule to summarize my visible weekly schedule.',
  ],
  [
    'advisor',
    'my_students_payment',
    '/advising-students',
    'Use my_students_payment to summarize which assigned students await an extra-hours payment decision.',
  ],
  [
    'coordinator',
    'pending_work',
    '/pending-work',
    'Use pending_work to summarize the current workflow backlog.',
  ],
  [
    'coordinator',
    'pending_students',
    '/pending-work',
    'Use pending_students to summarize the first page of students awaiting action.',
  ],
  [
    'administrator',
    'financial_records',
    '/financial-records',
    'Use financial_records to summarize the first page of extra-hours financial records.',
  ],
];

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  const failures = [];
  for (const [role, tool, source, question] of cases) {
    try {
      await checkRole(role, tool, source, question);
    } catch (error) {
      failures.push(`${role}/${tool}: ${error.message}`);
      console.error(`${role}/${tool}: failed`);
    }
  }
  if (failures.length) throw new Error(failures.join('; '));
  console.log('Demo authenticated database-to-provider role matrix passed');
} finally {
  await mongoose.disconnect();
}
