// Read-only integration check: real authentication and database services, stubbed model decisions.
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import { signToken } from '../src/utils/jwt.js';

const cases = [
  ['normal_student', 'my_notifications', '/?notifications=open'],
  ['advising_student', 'my_notifications', '/?notifications=open'],
  ['advisor', 'my_students_payment', '/advising-students'],
  ['coordinator', 'pending_work', '/pending-work'],
  ['coordinator', 'pending_students', '/pending-work'],
  ['coordinator', 'financial_records', '/financial-records'],
  ['administrator', 'financial_records', '/financial-records'],
];

// Make a real authenticated request while the model deterministically selects one read tool.
async function checkCase(role, tool, source) {
  const user = await User.findOne({ role, isActive: true });
  if (!user) throw new Error(`No active ${role} account for live check`);
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return {
      ok: true,
      json: async () =>
        calls === 1
          ? { type: 'tool', name: tool, id: 'call_live' }
          : { type: 'answer', content: 'Verified from the linked page.' },
    };
  };
  const response = await request(app)
    .post('/api/ask-wovn')
    .set('Authorization', `Bearer ${signToken(user)}`)
    .send({ question: `Check ${tool}` });
  if (response.status !== 200 || calls !== 2 || !response.body.data?.sources?.includes(source)) {
    throw new Error(`${role}/${tool} failed: HTTP ${response.status}, model turns ${calls}`);
  }
  console.log(`${role}/${tool}: passed`);
}

// Look for a student with a currently visible schedule without exposing student data.
async function checkSchedule(role) {
  const users = await User.find({ role, isActive: true }).limit(30);
  for (const user of users) {
    let calls = 0;
    globalThis.fetch = async () => ({
      ok: true,
      json: async () =>
        ++calls === 1
          ? { type: 'tool', name: 'my_schedule', id: 'call_schedule' }
          : { type: 'answer', content: 'Verified from the linked page.' },
    });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', `Bearer ${signToken(user)}`)
      .send({ question: 'When is my next lab and where?' });
    if (response.status === 200 && response.body.data?.sources?.includes('/my-schedule')) {
      console.log(`${role}/my_schedule: passed`);
      return;
    }
    if (response.status !== 404)
      throw new Error(`${role}/my_schedule failed: HTTP ${response.status}`);
  }
  console.log(`${role}/my_schedule: no visible schedule in current data`);
}

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  for (const entry of cases) await checkCase(...entry);
  await checkSchedule('normal_student');
  await checkSchedule('advising_student');
} finally {
  await mongoose.disconnect();
}
