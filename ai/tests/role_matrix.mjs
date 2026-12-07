// Read-only integration check of every Ask Wovn tool and logged-in role pairing.
import { createRequire } from 'node:module';

import app from '../../server/src/app.js';
import { env } from '../../server/src/config/env.js';
import User from '../../server/src/models/User.js';
import { getMyWeeklySchedule } from '../../server/src/services/schedule.service.js';
import { signToken } from '../../server/src/utils/jwt.js';

const requireServer = createRequire(new URL('../../server/package.json', import.meta.url));
const mongoose = requireServer('mongoose');
const request = requireServer('supertest');
const tools = {
  my_schedule: '/my-schedule',
  my_notifications: '/?notifications=open',
  my_students_payment: '/advising-students',
  pending_work: '/pending-work',
  pending_students: '/pending-work',
  financial_records: '/financial-records',
};
const allowed = {
  normal_student: ['my_schedule', 'my_notifications'],
  advising_student: ['my_schedule', 'my_notifications'],
  advisor: ['my_students_payment', 'my_notifications'],
  coordinator: ['pending_work', 'pending_students', 'financial_records', 'my_notifications'],
  administrator: ['financial_records', 'my_notifications'],
};

async function userForRole(role) {
  const users = await User.find({ role, isActive: true }).limit(30);
  if (!users.length) throw new Error(`No active ${role} account`);
  if (!['normal_student', 'advising_student'].includes(role)) return users[0];
  for (const user of users) {
    try {
      if (await getMyWeeklySchedule(user)) return user;
    } catch (error) {
      if (error.statusCode !== 404) throw error;
    }
  }
  throw new Error(`No ${role} with a visible schedule`);
}

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  let passed = 0;
  for (const role of Object.keys(allowed)) {
    const user = await userForRole(role);
    for (const [tool, source] of Object.entries(tools)) {
      let turns = 0;
      globalThis.fetch = async () => ({
        ok: true,
        json: async () =>
          ++turns === 1
            ? { type: 'tool', name: tool, id: 'role_matrix' }
            : { type: 'answer', content: 'Verified from the linked page.' },
      });
      const response = await request(app)
        .post('/api/ask-wovn')
        .set('Authorization', `Bearer ${signToken(user)}`)
        .send({ question: `Check ${tool}` });
      const permitted = allowed[role].includes(tool);
      if (
        permitted &&
        (response.status !== 200 || !response.body.data?.sources?.includes(source) || turns !== 2)
      ) {
        throw new Error(`${role}/${tool}: expected allowed, got HTTP ${response.status}`);
      }
      if (!permitted && (response.status !== 503 || turns !== 1)) {
        throw new Error(`${role}/${tool}: expected denied, got HTTP ${response.status}`);
      }
      passed += 1;
    }
  }
  console.log(`Ask Wovn role/tool matrix passed: ${passed}/30 (12 allowed, 18 denied)`);
} finally {
  await mongoose.disconnect();
}
