import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import { signToken } from '../src/utils/jwt.js';
import { getPublishedOfferingForTerm } from '../src/services/offering.service.js';

// This explicitly invoked harness retains all fixture documents and never resets the database.
const runId = `REQ022-QA-${Date.now()}`;
let phase = 'connect';
try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 });
  phase = 'indexes';
  await Promise.all([User.init(), Term.init(), Course.init(), Offering.init()]);
  phase = 'fixtures';
  const admin = await User.create({ email: `${runId.toLowerCase()}@guc.edu.eg`,
    fullName: runId, role: 'administrator', passwordHash: 'qa-fixture-not-login-password' });
  let term = await Term.findOne();
  if (!term) {
    const date = new Date('2026-10-04T09:00:00+03:00');
    term = await Term.create({ academicYear: '2026/2027', season: 'Winter', termStart: date,
      termEnd: date, teachingStart: date, teachingEnd: date, advisingDeadline: date, swapDeadline: date });
  }
  const token = signToken(admin);
  phase = 'http-and-persistence';
  const data = { course: { code: runId, name: 'REQ022 retained QA course' }, term: String(term._id),
    instructors: ['REQ022 QA instructor'], eligibleGroups: [{ major: 'CS', semester: 7 }, { major: 'DMET', semester: 7 }],
    // Keep this callback scoped to the current test fixture.
    isPublished: true, slots: ['lecture', 'tutorial', 'lab'].map((type) => ({ type, groupNumber: 1,
      day: 'Saturday', startTime: '08:00', endTime: '10:00', room: 'QA retained room', maxCapacity: 30 })) };
  // Traverse actual HTTP authentication and persistence for each submitted payload.
  async function post(payload) {
    return request(app).post('/api/offerings').set('Authorization', `Bearer ${token}`).send(payload);
  }
  const created = await post(data); assert.equal(created.status, 201);
  const stored = await Offering.findById(created.body.data.offering._id);
  assert.equal(stored.slots.length, 3);
  for (const slot of stored.slots) { assert.equal(slot.assignedCount, 0); assert.equal(slot.remainingCapacity, 30); }
  assert.equal((await getPublishedOfferingForTerm(stored._id, term._id)).id, stored.id);
  await assert.rejects(getPublishedOfferingForTerm(stored._id, new mongoose.Types.ObjectId()), { statusCode: 404 });
  assert.equal((await post(data)).status, 409);
  assert.equal((await post({ ...data, course: { ...data.course, name: 'Conflicting name' } })).status, 409);
  assert.equal((await post({ ...data, term: String(new mongoose.Types.ObjectId()) })).status, 404);
  assert.equal((await post({ ...data, slots: [{ ...data.slots[0], assignedCount: 1 }] })).status, 400);
  const raceData = { ...data, course: { code: `${runId}-race`, name: 'REQ022 retained concurrent course' }, isPublished: false };
  const race = await Promise.all([post(raceData), post(raceData)]);
  // Keep this callback scoped to the current test fixture.
  assert.deepEqual(race.map((res) => res.status).sort(), [201, 409]);
  // Keep this callback scoped to the current test fixture.
  const winner = race.find((res) => res.status === 201).body.data.offering;
  await assert.rejects(getPublishedOfferingForTerm(winner._id, term._id), { statusCode: 403 });
  assert.equal(await Course.countDocuments({ code: raceData.course.code }), 1);
  assert.equal(await Offering.countDocuments({ course: winner.course, term: term._id }), 1);
  const indexes = await Offering.collection.indexes();
  // Keep this callback scoped to the current test fixture.
  assert.ok(indexes.some((index) => index.unique && index.key.course === 1 && index.key.term === 1));
  console.log(JSON.stringify({ status: 'OK', checks: 12, runId, retained: {
    adminId: String(admin._id), termId: String(term._id), courseIds: [String(stored.course), winner.course],
    offeringIds: [stored.id, winner._id] }, persistedSlots: 6, uniqueIndexVerified: true }, null, 2));
} catch (error) {
  // Only emit a safe failure type; connection error text can include private infrastructure data.
  const category = /querySrv|DNS|ENOTFOUND|ECONNREFUSED/i.test(error.message) ? 'DNS/network'
    : /auth/i.test(error.message) ? 'authentication'
      : /timeout|timed out/i.test(error.message) ? 'timeout' : 'database operation';
  console.error(JSON.stringify({ status: 'X', runId, phase, category, errorName: error.name,
    errorCode: error.code, assertion: error.code === 'ERR_ASSERTION' ? error.message : 'Connection or database operation failed' }));
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
