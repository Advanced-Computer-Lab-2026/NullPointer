import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import { signToken } from '../src/utils/jwt.js';

// Every live run selects a newly named isolated database, never the configured application DB.
const qaDatabase = `uss_tfqa_${Date.now()}_${process.pid}`;
const ownedUsers = [];
const ownedTerms = [];
let passed = 0;
// Report safe assertion labels without connection strings or authentication values.
function check(label, condition) {
  assert.ok(condition, label);
  passed += 1;
  console.log(`OK ${label}`);
}

try {
  await mongoose.connect(env.mongoUri, { dbName: qaDatabase, serverSelectionTimeoutMS: 12000 });
  check('connection uses exact isolated QA database', mongoose.connection.name === qaDatabase);
  await Promise.all([User.init(), Term.init()]);
  const admin = await User.create({
    email: `qa${process.pid}@guc.edu.eg`,
    fullName: 'QA only',
    role: 'administrator',
    passwordHash: 'test-only-no-login',
    isActive: true,
  });
  ownedUsers.push(admin._id);
  const token = signToken(admin);
  const payload = {
    academicYear: '2090/2091',
    season: 'Winter',
    termStart: '2090-10-04T23:59:59.123+03:00',
    termEnd: '2001-01-01T00:00:00Z',
    teachingStart: '2090-10-05T00:00:00Z',
    teachingEnd: '2090-10-06T00:00:00Z',
    advisingDeadline: '2001-01-01T00:00:00Z',
    swapDeadline: '2090-10-10T00:00:00Z',
  };
  const created = await request(app)
    .post('/api/terms')
    .set('Authorization', `Bearer ${token}`)
    .send(payload);
  if (created.body.data?.term?._id) ownedTerms.push(created.body.data.term._id);
  check('POST creates term through real MongoDB', created.status === 201);
  const id = created.body.data.term._id;
  const before = await Term.findById(id).lean();
  check(
    'UTC millisecond instant persisted',
    before.termStart.toISOString() === '2090-10-04T20:59:59.123Z',
  );
  check(
    'MongoDB timestamps persisted',
    before.createdAt instanceof Date && before.updatedAt instanceof Date,
  );
  const duplicate = await request(app)
    .post('/api/terms')
    .set('Authorization', `Bearer ${token}`)
    .send(payload);
  check('actual compound index prevents duplicate creation', duplicate.status === 409);
  const updated = await request(app)
    .patch(`/api/terms/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ advisingDeadline: '2002-01-01T23:59:59.321+02:00' });
  check('PATCH permits revision of expired deadline', updated.status === 200);
  const after = await Term.findById(id).lean();
  check(
    'selected deadline persisted',
    after.advisingDeadline.toISOString() === '2002-01-01T21:59:59.321Z',
  );
  check(
    'omitted identity and date values preserved',
    String(after._id) === id &&
      after.termStart.getTime() === before.termStart.getTime() &&
      after.season === before.season,
  );
  const second = await request(app)
    .post('/api/terms')
    .set('Authorization', `Bearer ${token}`)
    .send({ ...payload, season: 'Summer' });
  if (second.body.data?.term?._id) ownedTerms.push(second.body.data.term._id);
  check('second identity created', second.status === 201);
  const conflict = await request(app)
    .patch(`/api/terms/${second.body.data.term._id}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ season: 'Winter' });
  check('actual compound index prevents conflicting update', conflict.status === 409);
  const invalid = await request(app)
    .patch(`/api/terms/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ academicYear: '2090/2092' });
  check('atomic model validator rejects nonconsecutive year', invalid.status === 400);
  check(
    'invalid update leaves stored record intact',
    (await Term.findById(id)).academicYear === payload.academicYear,
  );
} catch (error) {
  console.error(
    `Live QA failed: ${error.name}; passed checks: ${passed}. Connection details withheld.`,
  );
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState === 1) {
    // Delete only records owned by this run after checking the exact isolated database boundary.
    assert.equal(mongoose.connection.name, qaDatabase);
    assert.match(qaDatabase, /^uss_tfqa_\d+_\d+$/);
    await Term.deleteMany({ _id: { $in: ownedTerms } });
    await User.deleteMany({ _id: { $in: ownedUsers } });
    console.log(
      `QA cleanup complete: ${ownedTerms.length} owned terms, ${ownedUsers.length} owned users.`,
    );
  }
  await mongoose.disconnect();
  console.log(`Live checks passed: ${passed}`);
}
